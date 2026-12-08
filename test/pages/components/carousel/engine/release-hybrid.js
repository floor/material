// A fixture: the engine's release with another curve for the throws too slow for
// the cubic, which the engine settles on its spring. These lose their speed
// evenly instead. The page swaps this module for the built release.js with an
// import map when the hybrid curve is selected.
import * as built from "carousel/release/built";

export * from "carousel/release/built";

/** The cubic takes 3 · gap / speed; past this (s) it is the other curve's. */
const LONGEST_CUBIC = 2;

export const release = (input) => {
  const { position, velocity, landing } = input;
  const speed = Math.abs(velocity);
  const delta = landing === null ? 0 : landing - position;
  const gap = Math.abs(delta);
  if (speed < built.FLING_SPEED || !gap || Math.sign(delta) !== Math.sign(velocity) || (3 * gap) / speed <= LONGEST_CUBIC) {
    return built.release(input);
  }
  const duration = (2 * gap) / speed;
  return {
    kind: "throw",
    duration,
    at: (t) => !(t > 0) ? position : t >= duration ? landing
      : position + Math.sign(velocity) * (speed * t - (speed * speed * t * t) / (4 * gap)),
  };
};
