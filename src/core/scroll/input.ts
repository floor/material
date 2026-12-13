// src/core/scroll/input.ts
//
// Shared pointer-press lifecycle for custom scroll surfaces (carousel, time
// picker). Tracks the active pointer on the window while a press is held and
// normalizes release across pointerup, lostpointercapture, a buttons=0 move,
// window blur, visibilitychange and pointercancel.

export interface DragSessionOptions {
  /** The element that holds pointer capture during a drag. */
  target: HTMLElement;
  /** Pointer id of the active press. */
  pointerId: number;
  /**
   * Listen in the capture phase on window/document/target (default `true`,
   * matching the carousel engine). Set `false` when target-level bubble
   * listeners are needed alongside window listeners (e.g. non-composed shadow
   * events and capture-phase observers on the target).
   */
  capture?: boolean;
  /**
   * Treat `pointerType === "touch"` moves as held even when `buttons === 0`
   * (for synthetic touch events that omit `buttons`). Default `false`.
   */
  allowTouchWithoutButtons?: boolean;
  /** Called for a move while the primary button is held. */
  onMove: (event: PointerEvent) => void;
  /**
   * Whether a leaving event (lostpointercapture or a buttons=0 move with
   * non-zero coordinates) carries a position that should still be followed
   * before lifting. Window blur and WebKit's lostpointercapture at (0, 0) are
   * already excluded.
   */
  shouldFollowLeave?: (event: PointerEvent) => boolean;
  /**
   * The window the press is tracked on. Defaults to the view of the pressed
   * element's own document, so a factory created in one realm and mounted in a
   * same-origin iframe tracks the iframe; a surface can pass its view instead.
   */
  view?: Window;
  /** Called when the press ends by release (pointerup, buttons=0 move, lost capture, blur, hidden). */
  onLift: (event: Event) => void;
  /** Called when the press was cancelled (pointercancel). */
  onCancel: (event: PointerEvent) => void;
  /**
   * Optional cleanup callback invoked after listeners are removed and before
   * pointer capture is released, preserving exact teardown order.
   */
  onEnd?: () => void;
}

export interface DragSession {
  /** Removes all press listeners, runs `onEnd`, and releases pointer capture if still held. */
  end: () => void;
  /** A second press of another type reused this session's pointer ID. */
  refuse: (type: string) => void;
}

/**
 * Starts a window-scoped pointer-press session for a custom scroll surface.
 *
 * Chrome can end a mouse throw with a `lostpointercapture` and a `pointermove`
 * with `buttons === 0` before its `pointerup` arrives late on a busy page.
 * Treating both as a release — while ignoring WebKit's `(0, 0)` capture-loss
 * coordinates and ending cleanly on `blur` or `visibilitychange` — keeps
 * flicks gliding and prevents stuck drags.
 */
export const startDragSession = (options: DragSessionOptions): DragSession => {
  const { target, pointerId, capture = true, allowTouchWithoutButtons = false } = options;
  const doc = target.ownerDocument;
  const win = options.view ?? doc.defaultView ?? window;
  let active = true;
  let lastEvent: Event | undefined;
  const unlisten: Array<() => void> = [];

  // An up or cancel may have a missing or different type. Only a second
  // pointerdown can establish that a competing stream owns that type.
  let refused: Set<string> | undefined;
  const matches = (event: PointerEvent): boolean => {
    if (event.pointerId !== pointerId) return false;
    if (!refused?.has(event.pointerType)) return true;
    if (event.type === "pointerup" || event.type === "pointercancel") {
      refused.delete(event.pointerType);
      lastEvent = event; // The same event can bubble from the target to the window.
    }
    return false;
  };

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
    options.onEnd?.();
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
    const held = (event.buttons & 1) !== 0 || (allowTouchWithoutButtons && event.pointerType === "touch");
    (held ? options.onMove : leave)(event);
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

  const on = (host: EventTarget, type: string, handler: (event: never) => void, useCapture: boolean): void => {
    host.addEventListener(type, handler as EventListener, useCapture);
    unlisten.push(() => host.removeEventListener(type, handler as EventListener, useCapture));
  };

  if (capture) {
    on(win, "pointermove", handleMove, true);
    on(win, "pointerup", handleUp, true);
    on(win, "pointercancel", handleCancel, true);
    on(target, "lostpointercapture", handleLost, true);
  } else {
    on(target, "pointermove", handleMove, false);
    on(target, "pointerup", handleUp, false);
    on(target, "pointercancel", handleCancel, false);
    on(target, "lostpointercapture", handleLost, false);
    on(win, "pointermove", handleMove, false);
    on(win, "pointerup", handleUp, false);
    on(win, "pointercancel", handleCancel, false);
  }
  on(win, "blur", (event: Event) => { if (event.target === win && claim(event)) leave(event); }, true);
  on(doc, "visibilitychange", (event: Event) => { if (doc.visibilityState === "hidden" && claim(event)) leave(event); }, true);

  return {
    end,
    refuse(type) {
      if (type) (refused ??= new Set()).add(type);
    },
  };
};
