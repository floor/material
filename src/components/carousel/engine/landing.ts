// src/components/carousel/engine/landing.ts
//
// The stop a throw lands on: from a position, in a direction, for as far as its
// speed would carry it. Always at least one stop on.

import type { Stops } from "./geometry";

export type Ahead = (stops: Stops, position: number, way: number, travel: number) => number;

/** As many whole pages as it travels, from the stop behind it: the part of a page already dragged does not count. */
export const wholePages: Ahead = (stops, position, way, travel) => stops.ahead(position, way, travel);

/** The stop nearest to where it would end. */
export const nearestToEnd: Ahead = (stops, position, way, travel) => {
  const end = stops.nearest(position + Math.sign(way) * travel);
  const behind = stops.before(position);
  // The next stop in its direction, or the one it is on at an end.
  const next = way < 0 && behind < position ? behind : stops.next(behind, Math.sign(way)) ?? behind;
  return way > 0 ? Math.max(end, next) : Math.min(end, next);
};

/** The landing in use. The other one is in no bundle. */
export const ahead: Ahead = wholePages;
