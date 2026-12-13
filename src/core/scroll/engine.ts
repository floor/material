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
  /** A notched burst, or vertical wheel input routed to a horizontal track. */
  notch?: boolean;
  lone?: number | null;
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
    notchMs: number;
    pitch?: () => number;
    step?: InputOptions["step"];
    notchGlide?: number;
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
    turn.time = -Infinity;
    input?.end();
  };
  const throwTo = (landing: number | null, velocity: number): void => {
    const [start, end] = bounds() ?? [-Infinity, Infinity];
    const plan = release({ position: motion.position(), velocity, landing, start, end });
    motion.letGo(plan, landing);
  };
  const letGo = (speed: number, cause: "drag" | "wheel", notch = 0): void => {
    const position = motion.position();
    const stop = snap(position, speed, {
      cause, projected: project(position, speed), direction: direction(notch || speed),
      notch: notch !== 0, lone: motion.lone(),
    });
    if (stop === null) {
      if (speed) throwTo(null, speed);
      else options.onRest(position);
      return;
    }
    const target = clamp(stop);
    const gap = target - position;
    if (gap) {
      const velocity = notch && wheel.notchGlide
        ? Math.sign(gap) * Math.max(FLING_SPEED, (3 * Math.abs(gap)) / wheel.notchGlide)
        : speed;
      throwTo(target, velocity);
    }
    options.onTarget?.(target, cause);
    if (!gap && !motion.moving()) options.onRest(position);
  };

  const scrollTo = (px: number, mode: "animate" | "jump" = "animate"): void => {
    if (destroyed) return;
    endInput();
    if (mode === "jump") motion.jump(px);
    else motion.moveTo(px);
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
    turn.start += delta;
    turn.target += delta;
    if (motion.moving()) {
      if (velocity === null) motion.moveTo(target ?? destination + delta);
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
    turn.time = -Infinity;
    const binding = createInput({
      viewport, core: motion, axis,
      capture: hooks.capture, followCaptureLoss: hooks.followCaptureLoss,
      allowTouchWithoutButtons: hooks.allowTouchWithoutButtons, step: wheel.step,
      sign: hooks.sign ?? (() => 1), takes: hooks.takes ?? enabled,
      enabled: hooks.enabled, onTap: hooks.onTap, onLost: hooks.onLost,
      onPress: (event, primary) => {
        if (primary) turn.time = -Infinity;
        hooks.onPress?.(event, primary);
      },
      onCatch: hooks.onCatch ?? noop, onDrag: hooks.onDrag ?? noop,
      onRelease: (speed, wheelEnd) => letGo(speed, wheelEnd ? "wheel" : "drag"),
      quietMs: wheel.quietMs, notchMs: wheel.notchMs, pitch: wheel.pitch,
      fine: !wheel.notchGlide,
      yieldAtEdge: wheel.yieldAtEdge ? atEdge : undefined,
      onWheel: () => {
        turn.time = -Infinity;
        return hooks.onWheel?.() ?? true;
      },
      onClicks: (way) => letGo(0, "wheel", way),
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
