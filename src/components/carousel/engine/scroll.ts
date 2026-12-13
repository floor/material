// The 1 December preset. The carousel supplies geometry and stop selection.
// The synthetic engine owns the gesture, clocks, release and spring.
import { projectFling, type Snap, type Track } from "../../../core/scroll/engine";
import { ahead } from "../../../core/scroll/landing";
import { WHEEL_NOTCH } from "../../../core/scroll/motion";
import { FLING_SPEED, flingDistance } from "../../../core/scroll/release";
import type { Layout } from "./geometry";

export const trackFor = (layout: Layout | null): Track =>
  layout?.period ? { kind: "loop", period: layout.period }
    : { kind: "finite", bounds: layout?.stops.bounds ?? [0, 0] };

export const carouselPreset = (read: () => Layout | null, single: boolean, snap: boolean) => {
  const choose: Snap = (position, speed, intent) => {
    const stops = read()?.stops;
    if (!stops) return position;
    const { direction: way, projected } = intent;
    if (intent.cross) {
      // The opt-in vertical wheel accumulates to a stop on the horizontal strip.
      const reach = intent.fresh ? 1 : 0;
      let stop = stops.before(position);
      while (way * (stop - projected) < -reach || way * (stop - position) <= 0) {
        const next = stops.next(stop, way);
        if (next === undefined) break;
        stop = next;
      }
      return stop;
    }
    if (!snap) return null;
    if (intent.notch) {
      // One notch alone from a stop always goes on to the next.
      const lone = intent.lone;
      const reach = lone != null && Math.abs(stops.nearest(lone) - lone) < 1 ? WHEEL_NOTCH : 1;
      let stop = stops.before(position);
      if (way < 0 && stop < position) stop = stops.next(stop, 1) ?? stop;
      for (let next: number | undefined = stop; next !== undefined && way * (position - stop) >= reach; next = stops.next(stop, way)) stop = next;
      return stop;
    }
    if (intent.cause === "step") return ahead(stops, position + way, way, single ? 0 : Math.abs(projected - position));
    return Math.abs(speed) < FLING_SPEED ? stops.nearest(position)
      : ahead(stops, position, speed, single ? 0 : flingDistance(speed));
  };
  return {
    snap: choose, project: projectFling,
    wheel: { quietMs: 120, notchMs: snap ? 48 : 120, notchGlide: snap ? 0.3 : undefined, crossRate: 12 },
  };
};
