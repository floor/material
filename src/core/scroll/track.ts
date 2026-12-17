// src/core/scroll/track.ts
//
// Where a strip can stop, as positions: the last stop at or before a position,
// and the stop sets of a strip with ends (one per item, items at an end
// sharing one) and of one without ends (every pitch). A surface's layout
// places its items between these stops.

/** Where the strip stops, as positions. */
export interface Stops {
  /** The ends of the strip, or null when it has none */
  bounds: readonly [start: number, end: number] | null;
  /** The stop of an item: of its occurrence nearest a position, in a strip without ends */
  of: (index: number, near: number) => number;
  /** The item a stop stands for; `index` if it is one of them */
  indexAt: (stop: number, index: number) => number;
  nearest: (position: number) => number;
  /** The last stop at or before a position */
  before: (position: number) => number;
  /** The next stop in a direction, or undefined at an end */
  next: (stop: number, way: number) => number | undefined;
  /** As many whole pages ahead as it travels, and always at least one */
  ahead: (position: number, way: number, travel: number) => number;
}

/** The last of a list of stops at or before a position, the first of them before any. */
export const stopBefore = (stops: number[], position: number): number => {
  let low = 0;
  let high = stops.length - 1;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if (stops[middle]! <= position) low = middle;
    else high = middle - 1;
  }
  return low;
};

/** The stops of a strip with ends: one per item, and items at an end share one. */
export const finiteStops = (snaps: number[], end: number, pitch: number): Stops => {
  const stops = [...new Set(snaps)].sort((a, b) => a - b);
  return {
    bounds: [0, end],
    of: (index) => snaps[index]!,
    indexAt: (stop, index) => {
      if (snaps[index] === stop) return index;
      // The former Map could match NaN, which lastIndexOf cannot.
      if (Number.isNaN(stop)) {
        for (let at = snaps.length - 1; at >= 0; at--) {
          if (Number.isNaN(snaps[at])) return at;
        }
        return index;
      }
      const last = snaps.lastIndexOf(stop);
      return last < 0 ? index : last;
    },
    nearest: (position) => {
      const at = stopBefore(stops, position);
      const after = stops[at + 1];
      return after !== undefined && after - position <= position - stops[at]! ? after : stops[at]!;
    },
    before: (position) => stops[stopBefore(stops, position)]!,
    next: (stop, way) => stops[stopBefore(stops, stop) + way],
    ahead: (position, way, travel) => {
      const page = stopBefore(stops, position);
      const steps = Math.max(1, Math.trunc(travel / pitch));
      return stops[Math.min(stops.length - 1, Math.max(0, way > 0 ? page + steps : page + 1 - steps))]!;
    },
  };
};

export const modulo = (value: number, by: number): number => ((value % by) + by) % by;

/** The stops of a strip without ends: every pitch. */
export const endlessStops = (count: number, pitch: number): Stops => {
  // A stop is a whole number of pitches, which its division may miss by a hair.
  const page = (position: number): number => {
    const pages = position / pitch;
    return Math.abs(pages - Math.round(pages)) < 1e-6 ? Math.round(pages) : Math.floor(pages);
  };
  return {
    bounds: null,
    of: (index, near) => (index + count * Math.round((near / pitch - index) / count)) * pitch,
    indexAt: (stop) => modulo(Math.round(stop / pitch), count),
    nearest: (position) => Math.round(position / pitch) * pitch,
    before: (position) => page(position) * pitch,
    next: (stop, way) => (Math.round(stop / pitch) + way) * pitch,
    ahead: (position, way, travel) => {
      const steps = Math.max(1, Math.trunc(travel / pitch));
      return (way > 0 ? page(position) + steps : page(position) + 1 - steps) * pitch;
    },
  };
};
