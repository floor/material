// scripts/carousel-fluid-comparator.ts
// Pure row-vs-pin comparator for scripts/check-carousel-fluid-sweep.ts.

export type FluidDriftRow = { box: number; fade: number; opacity: number; visible: number };
export type FluidDriftPin = FluidDriftRow;

/**
 * Whether a measured fluid-SSR hydration row is no worse than its v3.17.1 pin.
 *
 * When v3.17.1 had a visible-set mismatch (`pin.visible === 1`), `driftOf`
 * could not pair slides and stored no box/fade/opacity pin (falling back to the
 * 0.50 / 0.02 absolute sentinel). Eliminating that visible-set mismatch
 * (`row.visible === 0`) is strictly better than `pin.visible === 1`.
 */
export const isNoWorseThanPin = (row: FluidDriftRow, pin: FluidDriftPin): boolean =>
  (pin.visible === 1 && row.visible === 0)
  || (row.box <= pin.box + 0.01 && row.fade <= pin.fade + 0.01 && row.opacity <= pin.opacity + 0.01
    && !(pin.visible === 0 && row.visible === 1));
