// The 1 December preset. The carousel supplies geometry and stop selection.
// The synthetic engine owns the gesture, clocks, release and spring.
import { projectFling, type Snap, type Track } from "../../../core/scroll/engine";
import { ahead, nearestToEnd } from "../../../core/scroll/landing";
import { FLING_SPEED, flingDistance } from "../../../core/scroll/release";
import type { Layout } from "./geometry";

export const trackFor = (layout: Layout | null): Track =>
  layout?.period ? { kind: "loop", period: layout.period }
    : { kind: "finite", bounds: layout?.stops.bounds ?? [0, 0] };

const freeWheel = { quietMs: 120, notchMs: 120, crossRate: 12 };
const snapWheel = { ...freeWheel, turn: { threshold: 3, carryMs: 250, rate: 12 } };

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
    if (intent.turn) return nearestToEnd(stops, position, way, Math.abs(projected - position));
    if (intent.cause === "step") return ahead(stops, position + way, way, single ? 0 : Math.abs(projected - position));
    return Math.abs(speed) < FLING_SPEED ? stops.nearest(position)
      : ahead(stops, position, speed, single ? 0 : flingDistance(speed));
  };
  return {
    snap: choose, project: projectFling,
    wheel: snap ? snapWheel : freeWheel,
  };
};
