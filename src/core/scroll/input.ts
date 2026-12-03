// src/core/scroll/input.ts
//
// Shared pointer-press lifecycle for custom scroll surfaces (carousel, time
// picker). Tracks the active pointer on the window while a press is held and
// normalizes release across pointerup, lostpointercapture, a buttons=0 move
// (Chrome on macOS), window blur, visibilitychange and pointercancel.

export interface DragSessionOptions {
  /** The element that holds pointer capture during a drag. */
  target: HTMLElement;
  /** Pointer id of the active press. */
  pointerId: number;
  /** Optional pointerType guard (an engine can reuse a pointerId across mouse and touch). */
  pointerType?: string;
  /** Called for a move while the primary button is held (or for a touch move). */
  onMove: (event: PointerEvent) => void;
  /**
   * Whether a leaving event (a buttons=0 move or lostpointercapture with
   * non-zero coordinates) carries a position that should still be followed
   * before lifting. Window blur and WebKit's lostpointercapture at (0, 0) are
   * already excluded.
   */
  shouldFollowLeave?: (event: PointerEvent) => boolean;
  /** Called when the press ends by release (pointerup, buttons=0 move, lost capture, blur, hidden). */
  onLift: (event: Event) => void;
  /** Called when the press is cancelled (pointercancel). */
  onCancel: (event: PointerEvent) => void;
}

export interface DragSession {
  /** Removes all press listeners and releases pointer capture if still held. */
  end: () => void;
}

/**
 * Starts a window-scoped pointer-press session for a custom scroll surface.
 *
 * Chrome on macOS can end a mouse throw with a `lostpointercapture` and a
 * `pointermove` with `buttons === 0` before its `pointerup` arrives late on a
 * busy page. Treating both as a release — while ignoring WebKit's `(0, 0)`
 * capture-loss coordinates and ending cleanly on `blur` or `visibilitychange`
 * — keeps flicks gliding and prevents stuck drags.
 */
export const startDragSession = (options: DragSessionOptions): DragSession => {
  const { target, pointerId, pointerType } = options;
  const doc = target.ownerDocument;
  const win = doc.defaultView ?? window;
  let active = true;
  let lastEvent: Event | undefined;
  const unlisten: Array<() => void> = [];

  const matches = (event: PointerEvent): boolean =>
    event.pointerId === pointerId && (pointerType === undefined || event.pointerType === pointerType);

  const claim = (event: Event): boolean => {
    if (!active || event === lastEvent) return false;
    lastEvent = event;
    return true;
  };

  const end = (): void => {
    if (!active) return;
    active = false;
    for (const off of unlisten) off();
    unlisten.length = 0;
    if (target.hasPointerCapture?.(pointerId)) target.releasePointerCapture(pointerId);
  };

  /**
   * The press has ended and its pointerup is late or unseen. A hand that moves
   * has let go there; one that had stopped, or whose end comes too late to
   * tell, rests where it was.
   */
  const leave = (event: Event): void => {
    if (!active) return;
    // A blur has no position, nor has WebKit's lost capture, which is at 0, 0.
    const { clientX, clientY } = event as PointerEvent;
    if ((clientX || clientY) && options.shouldFollowLeave?.(event as PointerEvent)) {
      options.onMove(event as PointerEvent);
    }
    if (!active) return;
    options.onLift(event);
  };

  const handleMove = (event: PointerEvent): void => {
    if (!matches(event) || !claim(event)) return;
    // The button is up: late as above, or its release went unseen, outside the
    // window, in a menu, or in a chord, whose release comes with its last button.
    // Touch moves never hover with buttons=0 in browsers, and synthetic touch
    // events in tests omit `buttons`.
    ((event.buttons & 1) || event.pointerType === "touch" ? options.onMove : leave)(event);
  };

  const handleUp = (event: PointerEvent): void => {
    if (!matches(event) || !claim(event)) return;
    options.onLift(event);
  };

  const handleCancel = (event: PointerEvent): void => {
    if (!matches(event) || !claim(event)) return;
    options.onCancel(event);
  };

  const handleLost = (event: PointerEvent): void => {
    // A touch is captured by what it presses until the drag takes it: losing
    // that capture is not losing the target's.
    if (!matches(event) || event.target !== target || !claim(event)) return;
    leave(event);
  };

  const on = (host: EventTarget, type: string, handler: (event: never) => void, capture = false): void => {
    host.addEventListener(type, handler as EventListener, capture);
    unlisten.push(() => host.removeEventListener(type, handler as EventListener, capture));
  };

  // Listen on both the target (so non-composed events inside a shadow root
  // still reach us, after capture-phase observers) and the window (for moves
  // and releases outside the target).
  on(target, "pointermove", handleMove);
  on(target, "pointerup", handleUp);
  on(target, "pointercancel", handleCancel);
  on(target, "lostpointercapture", handleLost);
  on(win, "pointermove", handleMove);
  on(win, "pointerup", handleUp);
  on(win, "pointercancel", handleCancel);
  on(win, "blur", (event: Event) => { if (event.target === win && claim(event)) leave(event); }, true);
  on(doc, "visibilitychange", (event: Event) => { if (doc.visibilityState === "hidden" && claim(event)) leave(event); }, true);

  return { end };
};
