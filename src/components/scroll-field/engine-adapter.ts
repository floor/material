// src/components/scroll-field/engine-adapter.ts
/**
 * Thin adapter matching the `core/scroll` `createScrollEngine` contract shape.
 * Delegates strictly to existing `src/core/scroll/*` modules (zero new motion
 * code). Replaced by a direct import once the chosen `core/scroll` contract
 * lands on `feat/scroll-engine`.
 */
import { startDragSession, type DragSession } from "../../core/scroll/input";
import { createMotion } from "../../core/scroll/motion";
import { release, flingDistance, FLING_SPEED, SETTLE_RATE } from "../../core/scroll/release";
import { endlessStops, finiteStops, type Stops } from "../../core/scroll/track";

export interface ScrollEngineAdapterOptions {
  axis: "y" | "x";
  track: () => "finite" | "loop";
  count: () => number;
  pitch: () => number;
  reducedMotion: () => boolean;
  connected: () => boolean;
  disabled: () => boolean;
  /** Resolves a target stop position (e.g. skipping disallowed rows). */
  snap: (position: number, velocity: number) => number;
  onFrame: (position: number) => void;
  onSettle: (position: number) => void;
  onTap?: (event: PointerEvent) => void;
  onLost?: () => void;
}

export interface ScrollEngineAdapter {
  position: () => number;
  moving: () => boolean;
  attach: (surface: HTMLElement) => () => void;
  scrollTo: (position: number, options?: { animate?: boolean }) => void;
  jump: (position: number) => void;
  rebase: (position: number) => void;
  stop: (finish?: boolean) => void;
}

export const createScrollEngineAdapter = (options: ScrollEngineAdapterOptions): ScrollEngineAdapter => {
  let wheelTimer: ReturnType<typeof setTimeout> | undefined;
  let drag: DragSession | undefined;

  const stops = (): Stops => {
    const count = Math.max(1, options.count());
    const pitch = Math.max(1, options.pitch());
    if (options.track() === "loop") return endlessStops(count, pitch);
    const snaps = Array.from({ length: count }, (_, i) => i * pitch);
    return finiteStops(snaps, (count - 1) * pitch, pitch);
  };

  const motion = createMotion({
    bounds: () => stops().bounds,
    reducedMotion: options.reducedMotion,
    connected: options.connected,
    onFrame: () => options.onFrame(motion.position()),
    onRest: () => options.onSettle(motion.position()),
  });

  const boundsOf = (): { start: number; end: number } => {
    const b = stops().bounds;
    return b ? { start: b[0], end: b[1] } : { start: -Infinity, end: Infinity };
  };

  const land = (velocity: number): void => {
    const projected = Math.abs(velocity) >= FLING_SPEED
      ? motion.position() + Math.sign(velocity) * flingDistance(velocity)
      : motion.position();
    const target = options.snap(projected, velocity);
    if (options.reducedMotion()) {
      motion.jump(target);
      options.onSettle(motion.position());
      return;
    }
    const { start, end } = boundsOf();
    const r = release({
      position: motion.position(),
      velocity,
      landing: target,
      start,
      end,
    });
    motion.letGo(r, target);
  };

  const clearWheelTimer = (): void => {
    if (wheelTimer !== undefined) {
      clearTimeout(wheelTimer);
      wheelTimer = undefined;
    }
  };

  const attach = (surface: HTMLElement): (() => void) => {
    const alongOf = (e: PointerEvent) => (options.axis === "y" ? e.clientY : e.clientX);
    const acrossOf = (e: PointerEvent) => (options.axis === "y" ? e.clientX : e.clientY);

    const onPointerDown = (e: PointerEvent): void => {
      if (options.disabled() || (e.pointerType === "mouse" && e.button !== 0)) return;
      clearWheelTimer();
      const pointerId = e.pointerId;
      motion.press(pointerId, alongOf(e), acrossOf(e), e.timeStamp, false);

      let dragged = false;
      drag?.end();
      drag = startDragSession({
        target: surface,
        pointerId,
        pointerType: e.pointerType,
        onMove: (ev) => {
          const moved = motion.move(ev.pointerId, alongOf(ev), acrossOf(ev), ev.timeStamp);
          if (moved) dragged = true;
        },
        onLift: (ev) => {
          drag = undefined;
          if (!options.connected()) {
            motion.cancel();
            options.onLost?.();
            return;
          }
          const velocity = motion.lift(ev.timeStamp || performance.now());
          if (!dragged && ev.type === "pointerup") {
            options.onTap?.(ev as PointerEvent);
            return;
          }
          if (velocity !== null) {
            land(velocity);
          } else {
            land(0);
          }
        },
        onCancel: () => {
          drag = undefined;
          motion.cancel();
          if (!options.connected()) options.onLost?.();
          else land(0);
        },
      });
    };

    const onWheel = (e: WheelEvent): void => {
      if (options.disabled()) return;
      const raw = options.axis === "y" ? e.deltaY : e.deltaX;
      if (!raw) return;
      e.preventDefault();
      clearWheelTimer();
      const pitch = Math.max(1, options.pitch());
      const px = e.deltaMode === 1 ? raw * pitch : e.deltaMode === 2 ? raw * pitch * 3 : raw;
      motion.wheel(px, e.deltaMode, e.timeStamp);
      wheelTimer = setTimeout(() => {
        wheelTimer = undefined;
        land(0);
      }, motion.notched() ? 150 : 110);
    };

    surface.addEventListener("pointerdown", onPointerDown);
    surface.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      clearWheelTimer();
      drag?.end();
      drag = undefined;
      motion.cancel();
      surface.removeEventListener("pointerdown", onPointerDown);
      surface.removeEventListener("wheel", onWheel);
    };
  };

  return {
    position: () => motion.position(),
    moving: () => motion.moving() || motion.pressed() || wheelTimer !== undefined,
    attach,
    scrollTo: (target, opts) => {
      clearWheelTimer();
      if (opts?.animate === false || options.reducedMotion()) {
        motion.jump(target);
        options.onSettle(motion.position());
      } else {
        motion.moveTo(target, SETTLE_RATE);
      }
    },
    jump: (target) => {
      clearWheelTimer();
      motion.jump(target);
    },
    rebase: (target) => {
      motion.rebase(target);
    },
    stop: (finish) => {
      clearWheelTimer();
      drag?.end();
      drag = undefined;
      if (finish) {
        const target = options.snap(motion.position(), 0);
        motion.jump(target);
        options.onSettle(motion.position());
      } else {
        motion.cancel();
      }
    },
  };
};
