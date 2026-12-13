// Synthetic scrolling in logical CSS pixels. A loop stays unwrapped so a
// renderer can distinguish two occurrences of the same item.
import { createMotion } from "./motion";
import { FLING_SPEED, flingDistance, release } from "./release";
import { createInput, type InputOptions } from "./viewport";

export type Track = { kind: "finite"; bounds: readonly [number, number] }
  | { kind: "loop"; period: number };
export type Cause = "drag" | "wheel" | "step" | "api";
export interface Intent {
  cause: Cause;
  projected: number;
  direction: -1 | 0 | 1;
  /** An exact step count, a continuous turn or a routed cross-axis wheel. */
  notch?: boolean;
  turn?: boolean;
  cross?: boolean;
  fresh?: boolean;
}
export type Snap = (px: number, pxPerSecond: number, intent: Intent) => number | null;
export interface ScrollEngineOptions {
  axis: "x" | "y";
  track: Track;
  /** Return null to coast without snapping. */
  snap: Snap;
  project?: (px: number, pxPerSecond: number) => number;
  wheel: {
    quietMs: number;
    pitch?: () => number;
    step?: InputOptions["step"];
    /** Project a continuous along-axis gesture onto stops, in CSS pixels. */
    turn?: { threshold: number; carryMs: number; rate?: number };
    crossRate?: number;
    yieldAtEdge?: boolean;
  };
  reducedMotion: () => boolean;
  connected: () => boolean;
  onFrame: (px: number) => void;
  onTarget?: (px: number, cause: Cause) => void;
  onRest: (px: number) => void;
  onCancel?: () => void;
}

export type ScrollInputHooks = Partial<Pick<InputOptions,
  "sign" | "takes" | "onPress" | "onDrag" | "onCatch" | "onWheel" | "enabled" | "onTap" | "onLost" | "capture" | "followCaptureLoss" | "allowTouchWithoutButtons">> & {
  crossWheel?: () => boolean;
  extent?: () => number;
};

export const projectFling = (px: number, speed: number): number =>
  Math.abs(speed) < FLING_SPEED ? px : px + Math.sign(speed) * flingDistance(speed);

const direction = (value: number): -1 | 0 | 1 => value < 0 ? -1 : value > 0 ? 1 : 0;
const noop = (): void => {};
const enabled = (): boolean => true;

export function createScrollEngine(options: ScrollEngineOptions) {
  const { axis, wheel, snap, project = projectFling } = options;
  let track = options.track;
  let view: Window | null = null;
  let input: ReturnType<typeof createInput> | undefined;
  let destroyed = false;
  let turn = { time: -Infinity, way: 0, start: 0, delta: 0, target: 0 };
  let along = { time: -Infinity, way: 0, start: 0, delta: 0, target: 0, speed: 0, active: false };
  const bounds = () => track.kind === "finite" ? track.bounds : null;
  const clamp = (px: number) => track.kind === "loop" ? px : Math.max(track.bounds[0], Math.min(track.bounds[1], px));
  const motion = createMotion({
    view: () => view ?? window, bounds,
    reducedMotion: options.reducedMotion,
    connected: options.connected,
    onFrame: () => options.onFrame(motion.position()),
    onRest: () => options.onRest(motion.position()),
  });
  const detach = (): void => {
    input?.destroy();
    input = undefined;
    motion.cancel();
    view = null;
  };
  const endInput = (): void => {
    along.time = turn.time = -Infinity;
    input?.end();
  };
  const throwTo = (landing: number | null, velocity: number): void => {
    const [start, end] = bounds() ?? [-Infinity, Infinity];
    const plan = release({ position: motion.position(), velocity, landing, start, end });
    motion.letGo(plan, landing);
  };
  const letGo = (speed: number, cause: "drag" | "wheel"): void => {
    const position = motion.position();
    const stop = snap(position, speed, {
      cause, projected: project(position, speed), direction: direction(speed),
    });
    if (stop === null) {
      if (speed) throwTo(null, speed);
      else options.onRest(position);
      return;
    }
    const target = clamp(stop);
    const gap = target - position;
    if (gap) {
      throwTo(target, speed);
    }
    options.onTarget?.(target, cause);
    if (!gap && !motion.moving()) options.onRest(position);
  };

  const scrollTo = (px: number, mode: "animate" | "jump" | "tap" = "animate"): void => {
    if (destroyed) return;
    endInput();
    if (mode === "jump") motion.jump(px);
    else motion.moveTo(px, undefined, mode === "tap");
    options.onTarget?.(clamp(px), "api");
  };

  // Geometry changes in the middle of a release keep its instantaneous speed.
  // A coordinate shift alone preserves the original clock and curve.
  const rebase = (next: Track, px: number, target?: number | null | "jump"): void => {
    if (destroyed) return;
    track = next;
    if (target === "jump") {
      motion.jump(px);
      return;
    }
    const velocity = motion.releaseSpeed();
    const destination = motion.destination();
    const delta = clamp(px) - motion.position();
    motion.rebase(px);
    along.start += delta;
    along.target += delta;
    turn.start += delta;
    turn.target += delta;
    if (motion.moving()) {
      if (velocity === null) motion.moveTo(target ?? destination + delta, undefined, motion.tapActive());
      else if (target != null) throwTo(target, velocity);
    }
    options.onFrame(motion.position());
  };

  const atEdge = (delta: number, reach = 0): boolean => {
    const limits = bounds();
    return !!limits && (delta < 0 ? motion.position() <= limits[0] + reach : motion.position() >= limits[1] - reach);
  };
  const attach = (viewport: HTMLElement, hooks: ScrollInputHooks): (() => void) => {
    if (destroyed) return noop;
    if (input) detach();
    view = viewport.ownerDocument?.defaultView ?? window;
    along.time = turn.time = -Infinity;
    const policy = wheel.turn;
    const binding = createInput({
      viewport, core: motion, axis,
      capture: hooks.capture, followCaptureLoss: hooks.followCaptureLoss,
      allowTouchWithoutButtons: hooks.allowTouchWithoutButtons, step: wheel.step,
      sign: hooks.sign ?? (() => 1), takes: hooks.takes ?? enabled,
      enabled: hooks.enabled, onTap: hooks.onTap, onLost: hooks.onLost,
      onPress: (event, primary) => {
        if (primary) along.time = turn.time = -Infinity;
        hooks.onPress?.(event, primary);
      },
      onCatch: hooks.onCatch ?? noop, onDrag: hooks.onDrag ?? noop,
      onRelease: (speed, wheelEnd) => letGo(speed, wheelEnd ? "wheel" : "drag"),
      quietMs: wheel.quietMs, pitch: wheel.pitch,
      onWheelTurn: policy && ((event, delta) => {
        // Refresh layout before choosing a stop or consuming the page's wheel.
        if (hooks.onWheel?.() === false) return;
        const unit = event.deltaMode === 1 ? 16
          : event.deltaMode === 2 ? hooks.extent?.() ?? (axis === "x" ? viewport.clientWidth : viewport.clientHeight) : 1;
        const pixels = delta * unit;
        const way = direction(pixels);
        const elapsed = event.timeStamp - along.time;
        if (elapsed >= wheel.quietMs || way !== along.way) {
          // A separate turn can arrive before the previous spring rests.
          // Count forward from its stop, but reverse from the visible strip.
          const px = motion.position();
          const goal = motion.destination();
          // A first turn taking over goTo, a tap or a throw starts where
          // the strip is drawn. Only the preceding wheel can lend its stop.
          const sameTurn = along.time !== -Infinity && way === along.way && goal === along.target;
          const start = sameTurn && way * (goal - px) > 0 ? goal : px;
          along = { time: event.timeStamp, way, start, delta: 0, target: start, speed: 0, active: false };
        } else {
          // Smooth the rate in px/ms, bounding coalesced events to an 8 ms interval.
          along.speed += 0.3 * (pixels / Math.max(8, elapsed) - along.speed);
        }
        along.time = event.timeStamp;
        along.delta += pixels;
        if (Math.abs(along.delta) < policy.threshold) {
          event.preventDefault();
          return;
        }
        const projected = clamp(along.start + along.delta + along.speed * policy.carryMs);
        const stop = snap(along.start, 0, { cause: "wheel", direction: way, turn: true, projected });
        if (stop === null) return;
        const advance = way * (stop - along.target) > 0;
        event.preventDefault();
        if (!advance) return;
        turn.time = -Infinity;
        // Reject noise before interrupting a release or inheriting speed
        // from an unrelated spring.
        if (!along.active && motion.destination() !== along.start) motion.cancel();
        along.active = true;
        along.target = stop;
        motion.moveTo(stop, policy.rate);
        options.onTarget?.(stop, "wheel");
      }),
      yieldAtEdge: wheel.yieldAtEdge ? atEdge : undefined,
      onWheel: () => {
        along.time = turn.time = -Infinity;
        return hooks.onWheel?.() ?? true;
      },
      onTurn: (travel, accumulate) => {
        const px = accumulate ? motion.destination() : motion.position();
        const stop = snap(px, 0, { cause: "step", direction: direction(travel), projected: px + travel, notch: accumulate });
        if (stop === null) motion.moveTo(motion.destination() + travel);
        else {
          motion.moveTo(stop);
          options.onTarget?.(clamp(stop), "step");
        }
      },
      onCross: (event) => {
        if (!hooks.crossWheel?.()) return;
        const delta = axis === "x" ? event.deltaY : event.deltaX;
        if (!delta || atEdge(delta, 1)) return;
        event.preventDefault();
        input?.end();
        along.time = -Infinity;
        const way = direction(delta);
        const fresh = event.timeStamp - turn.time >= wheel.quietMs || way !== turn.way;
        if (way !== turn.way) motion.cancel();
        if (fresh) turn = { time: 0, way, start: motion.position(), delta: 0, target: motion.position() };
        turn.time = event.timeStamp;
        const unit = event.deltaMode === 1 ? parseFloat(view!.getComputedStyle(viewport).lineHeight) || 16
          : event.deltaMode === 2 ? hooks.extent?.() ?? (axis === "x" ? viewport.clientWidth : viewport.clientHeight) : 1;
        turn.delta += delta * unit;
        const projected = clamp(turn.start + turn.delta);
        const stop = snap(turn.start, 0, { cause: "wheel", direction: way, cross: true, fresh, projected }) ?? projected;
        if (way * (stop - turn.target) > 0) {
          turn.target = stop;
          motion.moveTo(stop, wheel.crossRate);
          options.onTarget?.(stop, "wheel");
        }
      },
    });
    input = binding;
    return () => {
      if (input !== binding) return;
      detach();
    };
  };

  return {
    position: motion.position, destination: motion.destination,
    moving: motion.moving, pressed: motion.pressed, tracking: motion.tracking,
    wheeling: () => !!input?.wheeling(),
    scrollTo, rebase, attach, endInput,
    stop(mode: "finish" | "cancel" = "cancel"): void {
      if (destroyed) return;
      endInput();
      if (mode === "finish") {
        const px = motion.destination();
        motion.jump(snap(px, 0, { cause: "api", projected: px, direction: 0 }) ?? px);
      } else {
        motion.cancel();
        options.onCancel?.();
      }
    },
    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      detach();
    },
  };
}

export type ScrollEngine = ReturnType<typeof createScrollEngine>;
export const attachScrollInput = (engine: ScrollEngine, viewport: HTMLElement, hooks: ScrollInputHooks = {}): (() => void) =>
  engine.attach(viewport, hooks);
