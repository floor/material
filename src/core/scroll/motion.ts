// src/core/scroll/motion.ts
/*! @license Adapted from vlist, Copyright (c) 2026 Floor IO | MIT (see NOTICE) */
//
// One logical position: the hand, the throw, the spring and the wheel all move
// it, one at a time. It knows nothing of what it moves: no layout, no element,
// no axis. Its owner gives the bounds (none for a strip without ends, whose
// period is the owner's), and the stop to land on when it lets go. Adapted from
// vlist's src/synthetic/{motion,handler,driver}.ts at 56651dbd (3.8.13), MIT,
// Copyright (c) 2026 Floor IO: the permission notice is in NOTICE-vlist. The
// spring that keeps its speed when it is sent elsewhere is the time picker's
// scroll field's.

import { REST_DISTANCE, REST_SPEED, SETTLE_RATE, type ReleaseMotion } from "./release";

export interface MotionOptions {
  /** Where the position can go; null when it has no ends */
  bounds: () => readonly [start: number, end: number] | null;
  reducedMotion: () => boolean;
  /** Whether a movement goes on: not once what it moves has left the page */
  connected: () => boolean;
  /** The position has changed: draw it */
  onFrame: () => void;
  /** A movement has come to its end */
  onRest: () => void;
  /** Optional owning window for RAF/performance in same-origin iframes (defaults to window). */
  view?: () => Window;
  /** Minimum sample span (ms) before handSpeed looks back past the 100ms window (default 20). */
  minSpeedSpan?: number;
}

/** Travel (px) before a press is a drag */
const SLOP = 6;
/** A press that moves this much more across the axis is not for it, when it is locked */
const LOCK = 1.2;
const MAX_VELOCITY = 8000;
/** The hand's speed is that of its last samples (ms). */
const SAMPLE = 100;
/** An unseen end this long (ms) after the last sample says nothing of the hand. */
const LATE = 250;
/** A wheel silent for this long (ms) starts again from rest, and is read again. */
const WHEEL_GAP = 100;
/** A gesture whose first pixel delta is from here on may be a wheel's notches. */
export const WHEEL_NOTCH = 30;

export const createMotion = (options: MotionOptions) => {
  let position = 0;
  let velocity = 0;
  let phase: "idle" | "pending" | "tracking" | "moving" = "idle";
  let pointer: number | null = null;
  let locked = false;
  let pressSlop = SLOP;
  let pressAbsorbSlop = false;
  let startAlong = 0;
  let startAcross = 0;
  let lastAlong = 0;
  let trail: Array<[time: number, along: number]> = [];
  let frame = 0;
  /** The time a spring was last drawn at: a spring that takes over loses none */
  let clock: number | null = null;
  let wheelTime: number | null = null;
  /** The first delta of a gesture that may be notches, or 0 */
  let notch = 0;
  /** Where a gesture of one event so far began at rest, or null */
  let lone: number | null = null;
  /** The speed of a release's motion, while it runs */
  let releaseSpeed: (() => number) | null = null;
  /** How far the position has been moved under it */
  let shift = 0;
  let target = 0;

  const clamp = (value: number): number => {
    const bounds = options.bounds();
    return bounds ? Math.max(bounds[0], Math.min(bounds[1], value)) : value;
  };

  const hostWindow = (): Window => options.view?.() ?? window;

  /** Stops where it is. */
  const cancel = (): void => {
    if (frame) hostWindow().cancelAnimationFrame(frame);
    frame = 0;
    velocity = 0;
    clock = null;
    releaseSpeed = null;
    shift = 0;
    pointer = null;
    phase = "idle";
  };

  // Drawing can start another movement, which is not at rest.
  const rest = (): void => {
    if (phase === "idle") options.onRest();
  };

  const jump = (value: number): void => {
    cancel();
    position = target = clamp(value);
    options.onFrame();
    rest();
  };

  /** Runs a step every frame until it says the movement is over. */
  const run = (step: (now: number) => boolean): void => {
    const tick = (now: number): void => {
      frame = 0;
      if (!options.connected()) {
        cancel();
        options.onRest();
        return;
      }
      const over = step(now);
      if (over) {
        cancel();
        position = clamp(target);
      } else {
        frame = hostWindow().requestAnimationFrame(tick);
      }
      options.onFrame();
      if (over) rest();
    };
    frame = hostWindow().requestAnimationFrame(tick);
  };

  /** Goes to a position on a spring; a spring already running keeps its speed. */
  const moveTo = (to: number, rate = SETTLE_RATE): void => {
    const [speed, since] = [velocity, clock];
    cancel();
    target = clamp(to);
    if (options.reducedMotion() || target === position) {
      jump(target);
      return;
    }
    velocity = speed;
    clock = since;
    phase = "moving";
    run((now) => {
      const time = clock === null ? 0 : Math.max(0, Math.min(0.05, (now - clock) / 1000));
      clock = now;
      const offset = position - target;
      const carry = velocity + rate * offset;
      const decay = Math.exp(-rate * time);
      position = target + (offset + carry * time) * decay;
      velocity = (velocity - rate * carry * time) * decay;
      if (clamp(position) !== position) {
        position = clamp(position);
        velocity = 0;
      }
      return Math.abs(position - target) < REST_DISTANCE && Math.abs(velocity) < REST_SPEED;
    });
  };

  /** Lets go on a motion of the owner's: to land somewhere, or where it ends. */
  const letGo = (motion: ReleaseMotion, landing: number | null): void => {
    cancel();
    target = clamp(landing ?? motion.at(motion.duration));
    if (options.reducedMotion()) {
      jump(landing ?? position);
      return;
    }
    phase = "moving";
    // The release's own clock, read when the frame runs: the frame's time can
    // be earlier than the release.
    const win = hostWindow();
    const releasedAt = win.performance.now();
    const elapsed = (): number => Math.max(0, (win.performance.now() - releasedAt) / 1000);
    releaseSpeed = () => (motion.at(elapsed() + 1e-3) - motion.at(elapsed())) / 1e-3;
    const step = (): boolean => {
      const t = elapsed();
      if (t >= motion.duration) return true;
      const at = motion.at(t) + shift;
      position = clamp(at);
      // The ends are hard: a spring that would swing past one stops on it.
      return position !== at && position === target;
    };
    run(step);
  };

  /** Whether the hand's last sample is this recent, on the event clock. */
  const fresh = (now: number, within = SAMPLE): boolean => now - (trail[trail.length - 1]?.[0] ?? -Infinity) <= within;

  /** The hand's speed at its release, from the event clock: px/s. */
  const handSpeed = (now: number): number => {
    // A rest before the release does not throw.
    if (!fresh(now)) return 0;
    const latest = trail[trail.length - 1]!;
    let from = trail.find(([time]) => now - time <= SAMPLE)!;
    // A burst of samples that share their time: the last few that do span some.
    if (latest[0] - from[0] < (options.minSpeedSpan ?? 20)) from = trail[Math.max(0, trail.length - 8)]!;
    const span = latest[0] - from[0];
    const speed = span > 0 ? ((from[1] - latest[1]) / span) * 1000 : 0;
    return Math.max(-MAX_VELOCITY, Math.min(MAX_VELOCITY, speed));
  };

  return {
    position() { return position; },
    /** Where a movement is going; the position when there is none. */
    destination() { return phase === "moving" ? target : position; },
    moving() { return phase === "moving"; },
    /** The speed of a release that is running, or null. Calls the closure, not this method. */
    releaseSpeed() { return releaseSpeed && releaseSpeed(); },
    pressed() { return pointer !== null; },
    tracking() { return phase === "tracking"; },
    /** Whether a press that ends here has moved: its last sample is recent, or a drag has gone on from one less so. */
    moves: (now: number, along: number): boolean =>
      fresh(now) || (fresh(now, LATE) && phase === "tracking" && Math.abs(along - lastAlong) >= SLOP),
    cancel,
    jump,
    moveTo,
    letGo,
    /** Moves the position under what is happening to it: a drag, a spring or a coast goes on from there. */
    rebase(value: number): void {
      const by = clamp(value) - position;
      position += by;
      if (!releaseSpeed) return;
      shift += by;
      target += by;
    },
    /** A locked press that goes across the axis is the page's. */
    press(id: number, along: number, across: number, time: number, lock: boolean, slop = SLOP, absorbSlop = false): void {
      cancel();
      pointer = id;
      locked = lock;
      pressSlop = slop;
      pressAbsorbSlop = absorbSlop;
      startAlong = lastAlong = along;
      startAcross = across;
      trail = [[time, along]];
      phase = "pending";
    },
    /** Appends extra coalesced pointer samples to the velocity trail. */
    sample(id: number, along: number, time: number): void {
      if (id !== pointer) return;
      trail.push([time, along]);
      if (trail.length > 80) trail.shift();
    },
    /** Returns whether the position follows this pointer. */
    move(id: number, along: number, across: number, time: number): boolean {
      if (id !== pointer) return false;
      trail.push([time, along]);
      if (trail.length > 80) trail.shift();
      const wasPending = phase === "pending";
      if (wasPending) {
        const forward = Math.abs(along - startAlong);
        const sideways = Math.abs(across - startAcross);
        if ((locked ? Math.max(forward, sideways) : forward) < pressSlop) return false;
        // Across: the press is over.
        if (locked && sideways > forward * LOCK) {
          phase = "idle";
          pointer = null;
          return false;
        }
        phase = "tracking";
      }
      if (wasPending && pressAbsorbSlop) {
        lastAlong = startAlong + Math.sign(along - startAlong) * pressSlop;
      }
      position = clamp(position + lastAlong - along);
      lastAlong = along;
      options.onFrame();
      return true;
    },
    /** Ends a press, and returns the hand's speed if it was a drag, else null. */
    lift(time: number): number | null {
      const dragged = phase === "tracking";
      pointer = null;
      phase = "idle";
      return dragged ? handSpeed(time) : null;
    },
    /** Whether the wheel's gesture looks like notches: each a whole number of its first one, which is not small. */
    notched() { return notch > 0; },
    lone() { return lone; },
    /**
     * A turn of the wheel along the axis. Pixels move it at once. Lines and
     * pages return how far they ask to go, for a stop to be found.
     */
    wheel(delta: number, mode: number, time: number): number | null {
      lone = null;
      if (wheelTime === null || time - wheelTime > WHEEL_GAP) {
        if (phase === "idle") lone = position;
        if (wheelTime !== null) cancel();
        notch = mode || Math.abs(delta) < WHEEL_NOTCH ? 0 : Math.abs(delta);
      }
      wheelTime = time;
      if (mode === 0) {
        const notches = Math.abs(delta) / notch;
        if (!(notches > 0.5 && Math.abs(notches - Math.round(notches)) <= 0.02)) notch = 0;
        cancel();
        position = clamp(position + delta);
        options.onFrame();
        return null;
      }
      const step = mode === 2 ? 320 : 40;
      return step * Math.sign(delta) * Math.max(1, Math.round(Math.abs(delta) / step));
    },
  };
};

export type Motion = ReturnType<typeof createMotion>;
