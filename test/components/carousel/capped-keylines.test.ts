/**
 * Reduced-motion multi-browse: the capped keylines must keep a preview slot
 * whenever the room left after the full slots is real, not only when it is
 * left after one more gap than the slots need.
 */
import { describe, test, expect } from 'bun:test';
import { cappedKeylines, type KeylineRules } from '../../../src/components/carousel/keylines';

const rules: KeylineRules = {
  minSmallSize: 40,
  maxSmallSize: 56,
  anchorSize: 10,
  mediumLargeThreshold: 0.85,
};

describe('capped keylines under reduced motion', () => {
  test('288 px with 280 px items and 8 px gaps keeps a preview slot in the 8 px left over', () => {
    const keylines = cappedKeylines(288, 280, 8, rules);
    const slots = keylines.filter((k) => !k.isAnchor);
    expect(slots.map((k) => k.size)).toHaveLength(2);
    expect(slots[0]!.size).toBe(280);
    expect(slots[1]!.size).toBeLessThan(280);
  });

  test('280 px has no room left over, so it keeps one full slot', () => {
    const keylines = cappedKeylines(280, 280, 8, rules);
    expect(keylines.filter((k) => !k.isAnchor).map((k) => k.size)).toEqual([280]);
  });
});
