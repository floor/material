// src/components/fab-menu/stagger.ts

import { motionFrameDefaults } from "../../core/motion/reader";

/**
 * The stagger of the FAB menu's items, from Compose: the number of visible
 * items animates on the SlowEffects spring (damping ratio 1, stiffness 800;
 * ExpressiveMotionTokens), as an Int with a visibility threshold of 1, and an
 * item shows while `index >= count - visible` (FloatingActionButtonMenu.kt).
 * Opening, the items appear nearest the FAB first; closing, the farthest one
 * leaves first. The delays are for a list above the FAB, where the last item
 * is the nearest. A list below the FAB reverses them.
 *
 * A critically damped spring from `from` to `to` is
 *   x(t) = to + (from - to)(1 + ωt)e^(-ωt),  ω = √stiffness.
 * The Int count is x truncated, and reaches its target once the spring is
 * within the threshold (1) of it.
 */
/** The time, in ms, at which the remaining fraction falls to `fraction` (0 < fraction ≤ 1). */
const timeFor = (fraction: number, omega: number): number => {
  if (fraction >= 1) return 0;
  const remaining = (t: number): number => (1 + omega * t) * Math.exp(-omega * t);
  let low = 0;
  let high = 1;
  for (let i = 0; i < 40; i++) {
    const mid = (low + high) / 2;
    if (remaining(mid) > fraction) low = mid;
    else high = mid;
  }
  return Math.round(high * 1000);
};

/**
 * Each item's delay in ms, in list order (index 0 is the top item, the last
 * one is nearest the FAB).
 *
 * Opening (0 → n): the item j places from the FAB (0 nearest) shows once the
 * count reaches j + 1, and the count reaches n with n - 1, within the
 * threshold. Closing (n → 0): the item j places from the FAB hides once the
 * count falls below j + 1, the last within the threshold of 0.
 */
export const staggerDelays = (count: number, opening: boolean, stiffness = motionFrameDefaults("fab-menu-stagger").stiffness): number[] => {
  const omega = Math.sqrt(stiffness);
  return Array.from({ length: count }, (_, index) => {
    const fromFab = count - 1 - index;
    if (opening) {
      const reached = Math.min(fromFab + 1, Math.max(count - 1, 1));
      return timeFor(1 - reached / count, omega);
    }
    return timeFor(Math.min(fromFab + 1, count) / count, omega);
  });
};
