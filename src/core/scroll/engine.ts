// src/core/scroll/engine.ts
//
// The one headless scroll engine: input sessions, release velocity, motion
// (spring, decay, glide), track (finite bounds or loop) and the frame scheduler
// in one place. A component plugs in a snap strategy as a pure function; the
// engine knows nothing of what it moves — no element, no layout, no component.
//
// Contract: briefs/scroll-engine-contract.md (2026-12-13).

import { createMotion, type Motion } from "./motion";

export type ScrollAxis = "x" | "y";
export type ScrollTrackKind = "finite" | "loop";

export interface ScrollEngineOptions {
  axis: ScrollAxis;
  /** finite: the position is clamped to the bounds; loop: it wraps by the owner's period */
  track: ScrollTrackKind;
  /** The snap strategy: where a release at (position, velocity) lands. */
  snap: (position: number, velocity: number) => number;
  /** Where the position can go; null when it has no ends */
  bounds: () => readonly [start: number, end: number] | null;
  reducedMotion: () => boolean;
  /** Whether a movement goes on: not once what it moves has left the page */
  connected: () => boolean;
  /** The position has changed: draw it */
  onFrame: (position: number) => void;
  /** A movement has come to its end */
  onRest: (position: number) => void;
}

export interface ScrollEngine extends Motion {
  readonly axis: ScrollAxis;
  readonly track: ScrollTrackKind;
  /** The component's snap strategy, evaluated at (position, velocity). */
  snapAt(position: number, velocity: number): number;
  /** Programmatic move: instant (jump) or animated (spring) to `target`. */
  scrollTo(target: number, opts?: { instant?: boolean; rate?: number }): void;
  /** Stops where it is. */
  stop(): void;
  /** Binds a component's input policy to a target element; returns nothing, detach removes it. */
  attachInput(target: HTMLElement, bind: (engine: ScrollEngine, target: HTMLElement) => () => void): void;
  detachInput(target: HTMLElement): void;
}

export const createScrollEngine = (options: ScrollEngineOptions): ScrollEngine => {
  const motion = createMotion({
    bounds: options.bounds,
    reducedMotion: options.reducedMotion,
    connected: options.connected,
    onFrame: () => options.onFrame(motion.position()),
    onRest: () => options.onRest(motion.position()),
  });
  const bindings = new Map<HTMLElement, () => void>();
  const engine: ScrollEngine = {
    ...motion,
    axis: options.axis,
    track: options.track,
    snapAt: (position, velocity) => options.snap(position, velocity),
    scrollTo: (target, opts) => {
      if (opts?.instant) motion.jump(target);
      else motion.moveTo(target, opts?.rate);
    },
    stop: () => motion.cancel(),
    attachInput: (target, bind) => {
      bindings.get(target)?.();
      bindings.set(target, bind(engine, target));
    },
    detachInput: (target) => {
      bindings.get(target)?.();
      bindings.delete(target);
    },
  };
  return engine;
};
