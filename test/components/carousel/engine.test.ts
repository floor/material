// test/components/carousel/engine.test.ts
//
// The keyline engine against the Material 3 carousel rules (Compose
// CarouselDefaults, Keylines.kt, Arrangement.kt, Strategy.kt).
import { describe, test, expect } from 'bun:test';
import { JSDOM } from 'jsdom';
import { installGlobals } from '../../dom-globals';
import { createSlides } from '../../../src/components/carousel/engine/slides';
import type { Layout } from '../../../src/components/carousel/engine/geometry';
import {
  KeylineRules,
  multiBrowseKeylines,
  heroKeylines,
  uncontainedKeylines,
  fullScreenKeylines,
  firstFocalIndex,
} from '../../../src/components/carousel/keylines';
import {
  createStrategy,
  keylinesForScrollOffset,
  snapPositionOffset,
  maxScrollOffset,
  placeItem,
  placeItemInto,
} from '../../../src/components/carousel/strategy';
import { createLayout, type Placement } from '../../../src/components/carousel/engine/geometry';

const rules: KeylineRules = { minSmallSize: 40, maxSmallSize: 56, anchorSize: 10, mediumLargeThreshold: 0.85 };

const nonAnchors = (list: ReturnType<typeof multiBrowseKeylines>) => list.filter((k) => !k.isAnchor);
const sizes = (list: ReturnType<typeof multiBrowseKeylines>) => nonAnchors(list).map((k) => Math.round(k.size));

describe('carousel keylines', () => {
  test('multi-browse fits one large, one medium and one small item into a compact container', () => {
    const list = multiBrowseKeylines(360, 200, 8, 10, rules);
    const items = nonAnchors(list);
    expect(list[0]!.isAnchor && list[list.length - 1]!.isAnchor).toBe(true);
    expect(items.length).toBe(3);
    const [large, medium, small] = items.map((k) => k.size) as [number, number, number];
    expect(large).toBeGreaterThan(medium);
    expect(medium).toBeGreaterThan(small);
    expect(small).toBeGreaterThanOrEqual(40);
    expect(small).toBeLessThanOrEqual(56);
    // the items and the two gaps between them fill the container
    expect(Math.round(large + medium + small + 2 * 8)).toBe(360);
    // the large item starts at the leading edge
    expect(items[0]!.offset - items[0]!.size / 2).toBeCloseTo(0, 5);
  });

  test('multi-browse at a 682px host shows a large, a medium and a small item', () => {
    // Specs read 2026-12-11: https://m3.material.io/components/carousel/specs
    // page: "shows at least one large, medium, and small carousel item".
    // The host is 682px. 16px on both sides leaves a 650px content box.
    const items = nonAnchors(multiBrowseKeylines(682 - 32, 280, 8, 10, rules));
    const large = items.filter((k) => k.isFocal);
    const rest = items.filter((k) => !k.isFocal);
    const small = rest.filter((k) => k.size <= rules.maxSmallSize);
    const medium = rest.filter((k) => k.size > rules.maxSmallSize);
    expect(large.length).toBeGreaterThan(0);
    expect(medium.length).toBe(1);
    expect(small.length).toBe(1);
    expect(large[0]!.size).toBeGreaterThan(medium[0]!.size);
    expect(medium[0]!.size).toBeGreaterThan(small[0]!.size);
  });

  test('multi-browse adds large items as the container grows', () => {
    expect(sizes(multiBrowseKeylines(360, 280, 8, 10, rules))).toEqual([296, 56]);
    expect(sizes(multiBrowseKeylines(800, 280, 8, 10, rules))).toEqual([280, 280, 168, 48]);
    expect(sizes(multiBrowseKeylines(1200, 280, 8, 10, rules))).toEqual([280, 280, 280, 280, 48]);
  });

  test('multi-browse drops small then medium slots when there are fewer items than slots', () => {
    const list = multiBrowseKeylines(360, 280, 8, 2, rules);
    expect(nonAnchors(list).length).toBe(2);
  });

  test('hero shows one large and one small item, the small one between 40 and 56', () => {
    const list = heroKeylines(360, null, 8, 5, false, rules);
    const items = nonAnchors(list);
    expect(items.length).toBe(2);
    expect(items[0]!.isFocal).toBe(true);
    expect(items[1]!.size).toBeGreaterThanOrEqual(40);
    expect(items[1]!.size).toBeLessThanOrEqual(56);
    expect(Math.round(items[0]!.size + items[1]!.size + 8)).toBe(360);
  });

  test('centred hero puts the large item between two small ones', () => {
    const list = heroKeylines(360, null, 8, 5, true, rules);
    const items = nonAnchors(list);
    expect(items.map((k) => k.isFocal)).toEqual([false, true, false]);
    expect(items[1]!.offset).toBeCloseTo(180, 5);
  });

  test('hero with a single item goes full width', () => {
    const list = heroKeylines(360, null, 8, 1, false, rules);
    expect(sizes(list)).toEqual([360]);
  });

  test('uncontained keeps one uniform item size flowing past the container edge', () => {
    const list = uncontainedKeylines(700, 280, 8, rules);
    const items = nonAnchors(list);
    expect(items.filter((k) => k.isFocal).length).toBe(3);
    expect(items[0]!.size).toBe(280);
    expect(items[1]!.size).toBe(280);
    expect(items[2]!.size).toBe(280);
    // 2 * (280 + 8) + 280 = 856: the third item flows past 700 with 156 cutoff
    const cut = items.at(-1)!;
    expect(cut.size).toBe(280);
    expect(cut.cutoff).toBe(156);
  });

  test('full-screen is one item the size of the container', () => {
    expect(sizes(fullScreenKeylines(800, 16, rules))).toEqual([800]);
  });

  test('an empty container yields no keylines', () => {
    expect(multiBrowseKeylines(0, 280, 8, 5, rules)).toEqual([]);
    expect(heroKeylines(0, null, 8, 5, false, rules)).toEqual([]);
  });
});

describe('carousel strategy', () => {
  const list = multiBrowseKeylines(360, 280, 8, 10, rules);
  const strategy = createStrategy(list, 360, 8, 16, 16);

  test('is valid and measures items in large units', () => {
    expect(strategy.valid).toBe(true);
    expect(strategy.itemSize).toBeCloseTo(list[firstFocalIndex(list)]!.size, 5);
    expect(strategy.startSteps.length).toBeGreaterThanOrEqual(1);
    expect(strategy.endSteps.length).toBeGreaterThan(1);
  });

  test('items snap at the focal slot; the last ones snap where they land large at the trailing edge', () => {
    expect(snapPositionOffset(strategy, 0, 10)).toBe(0);
    expect(snapPositionOffset(strategy, 4, 10)).toBe(0);
    expect(snapPositionOffset(strategy, 9, 10)).toBeGreaterThan(0);
  });

  test('keylines shift near the end so the last item is large at the trailing edge', () => {
    const max = maxScrollOffset(strategy, 10);
    const atEnd = keylinesForScrollOffset(strategy, max, max);
    const focal = atEnd.filter((k) => k.isFocal);
    const last = focal.at(-1)!;
    expect(last.offset + last.size / 2).toBeCloseTo(360 - 16, 0);
    expect(keylinesForScrollOffset(strategy, max / 2, max)).toBe(strategy.defaultKeylines);
  });

  test('places an item on the keyline its unadjusted centre falls on', () => {
    const scrollOffset = -snapPositionOffset(strategy, 0, 10);
    const keylines = keylinesForScrollOffset(strategy, scrollOffset, maxScrollOffset(strategy, 10));
    // the leading padding is taken out of the items (16dp over 2 items) and shifts them by 16dp
    const first = placeItem(strategy, keylines, 0, scrollOffset);
    expect(first.size).toBeCloseTo(strategy.itemSize - 8, 0);
    expect(first.center - first.size / 2).toBeCloseTo(16, 0);
    const third = placeItem(strategy, keylines, 2, scrollOffset);
    expect(third.size).toBeLessThan(first.size);
  });

  test('a hero opening keeps the small preview at 40dp and still fills the container', () => {
    // Specs read 2026-11-27: https://m3.material.io/components/carousel/specs
    // Small items are 40–56dp. At 682px the small slot is already at 40, and
    // the 16dp leading padding used to push it to 32 (hero) or 34.67 (centred).
    const open = (centered: boolean) => {
      const list = heroKeylines(682, null, 8, 6, centered, rules);
      const strategy = createStrategy(list, 682, 8, 16, 16);
      const scrollOffset = -snapPositionOffset(strategy, 0, 6);
      const keylines = keylinesForScrollOffset(strategy, scrollOffset, maxScrollOffset(strategy, 6));
      const items = keylines.filter((k) => !k.isAnchor);
      const first = placeItem(strategy, keylines, 0, scrollOffset);
      const second = placeItem(strategy, keylines, 1, scrollOffset);
      return { items, first, second };
    };
    for (const centered of [false, true]) {
      const { items, first, second } = open(centered);
      expect(second.size).toBeGreaterThanOrEqual(40);
      expect(Math.min(...items.map((k) => k.size))).toBeGreaterThanOrEqual(40);
      expect(first.center - first.size / 2).toBeCloseTo(16, 0);
      const sum = items.reduce((total, k) => total + k.size, 0) + (items.length - 1) * 8;
      expect(sum).toBeCloseTo(682 - 16, 0);
    }
  });

  test('contained layouts sit flush in the content box, and uncontained still leads by 16', () => {
    // Specs read 2026-12-11: https://m3.material.io/components/carousel/specs
    // 16dp on both sides of the container is outside this box. The strip itself is flush,
    // at rest and at the end, so the inset does not depend on the scroll.
    const place = (layout: NonNullable<ReturnType<typeof createLayout>>, position: number, index: number): Placement => {
      const out: Placement = { start: 0, inset: 0, fade: 1, offscreen: false };
      layout.place(position)(index, out);
      return out;
    };
    for (const variant of ['multi-browse', 'hero', 'hero-center'] as const) {
      const size = 682;
      const layout = createLayout({ config: {}, variant, gap: 8, padding: 16, size, count: 6, reduced: false })!;
      const first = place(layout, 0, 0);
      expect(first.start + first.inset).toBeCloseTo(0, 0);
      const end = layout.stops.bounds?.[1] ?? 0;
      const last = place(layout, end, 5);
      expect(size - (last.start + layout.itemSize - last.inset)).toBeCloseTo(0, 0);
    }
    const open = createLayout({ config: {}, variant: 'uncontained', gap: 8, padding: 16, size: 682, count: 6, reduced: false })!;
    expect(place(open, 0, 0).start).toBeCloseTo(16, 0);
  });

  test('an invalid strategy snaps at zero', () => {
    const empty = createStrategy([], 0, 8, 16, 16);
    expect(empty.valid).toBe(false);
    expect(snapPositionOffset(empty, 0, 3)).toBe(0);
  });
});

// The scroll path runs these for every slide on every scroll event, so they
// write into what the caller hands them and allocate nothing. They must give
// exactly what the allocating forms give: the same arithmetic, bit for bit.
describe('carousel placement without allocation', () => {
  // The contained variants: an uncontained strip is laid out with no keylines.
  const cases: Array<[string, () => ReturnType<typeof multiBrowseKeylines>, number, number]> = [
    ['multi-browse, compact', () => multiBrowseKeylines(360, 200, 8, 10, rules), 360, 10],
    ['multi-browse, wide', () => multiBrowseKeylines(800, 186, 8, 30, rules), 800, 30],
    ['hero', () => heroKeylines(682, null, 8, 6, false, rules), 682, 6],
    ['hero, centred', () => heroKeylines(682, null, 8, 6, true, rules), 682, 6],
    ['full-screen', () => fullScreenKeylines(400, 8, rules), 400, 5],
  ];

  for (const [name, make, container, count] of cases) {
    const strategy = createStrategy(make(), container, 8, 16, 16);
    const max = maxScrollOffset(strategy, count);
    // Before the start, through both shift ranges, and past the end.
    const offsets = Array.from({ length: 241 }, (_, step) => -40 + (step * (max + 80)) / 240);

    test(`${name}: placeItemInto gives placeItem's size and centre for every slide at every offset`, () => {
      const out = { size: 0, center: 0 };
      let compared = 0;
      for (const scrollOffset of offsets) {
        const keylines = keylinesForScrollOffset(strategy, scrollOffset, max);
        for (let index = 0; index < count; index++) {
          const expected = placeItem(strategy, keylines, index, scrollOffset);
          placeItemInto(strategy, keylines, index, scrollOffset, out);
          expect(out.size).toBe(expected.size);
          expect(out.center).toBe(expected.center);
          compared++;
        }
      }
      expect(compared).toBe(offsets.length * count);
    });

    test(`${name}: keylinesForScrollOffset into a scratch list gives the same keylines, in the same list each time`, () => {
      const scratch: ReturnType<typeof multiBrowseKeylines> = [];
      let interpolated = 0;
      for (const scrollOffset of offsets) {
        const expected = keylinesForScrollOffset(strategy, scrollOffset, max);
        const got = keylinesForScrollOffset(strategy, scrollOffset, max, false, scratch);
        expect(got).toEqual(expected);
        if (expected === strategy.defaultKeylines) {
          // The default keylines are handed out themselves, never copied or written to.
          expect(got).toBe(strategy.defaultKeylines);
        } else {
          expect(got).toBe(scratch);
          interpolated++;
        }
      }
      if (strategy.startShiftDistance > 0 || strategy.endShiftDistance > 0) expect(interpolated).toBeGreaterThan(0);
    });

    test(`${name}: the scratch list leaves the strategy's own keylines untouched`, () => {
      const before = JSON.stringify([strategy.defaultKeylines, strategy.startSteps, strategy.endSteps]);
      const scratch: ReturnType<typeof multiBrowseKeylines> = [];
      for (const scrollOffset of offsets) keylinesForScrollOffset(strategy, scrollOffset, max, false, scratch);
      expect(JSON.stringify([strategy.defaultKeylines, strategy.startSteps, strategy.endSteps])).toBe(before);
    });

    test(`${name}: rounding to the nearest step still hands out the step itself`, () => {
      const scratch: ReturnType<typeof multiBrowseKeylines> = [];
      for (const scrollOffset of offsets) {
        const stepped = keylinesForScrollOffset(strategy, scrollOffset, max, true, scratch);
        expect(stepped).toBe(keylinesForScrollOffset(strategy, scrollOffset, max, true));
        expect(stepped).not.toBe(scratch);
      }
    });
  }
});

// start + inset is the visible edge. A later placement can keep that sum and
// still change the inset, which changes the painted span.
describe('carousel slide span', () => {
  test('the same visible edge with a different inset rewrites the width', () => {
    const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>');
    const restore = installGlobals({
      window: dom.window,
      document: dom.window.document,
      HTMLElement: dom.window.HTMLElement,
      Element: dom.window.Element,
      Node: dom.window.Node,
    }, () => dom.window.close());
    try {
      const host = dom.window.document.createElement('div');
      dom.window.document.body.append(host);
      const slides = createSlides(
        { element: host, getClass: (name) => `mtrl-${name}` },
        { config: { prefix: 'mtrl', slides: [{ title: 'One' }] }, vertical: false, corner: '0', onChange: () => {} },
      );
      let start = 40;
      let inset = 0;
      const layout = {
        itemSize: 200,
        stops: { bounds: [0, 1] },
        range: () => [0, 0],
        place: () => (_occurrence: number, out: Placement) => {
          out.start = start;
          out.inset = inset;
          out.fade = 1;
          out.offscreen = false;
        },
      } as unknown as Layout;
      slides.draw(layout, 0, 1, []);
      const element = slides.records[0]!.element!;
      expect(element.style.width).toBe('200px');
      // 20 + 20 is the same edge as 40 + 0. The span is the item minus both insets.
      start = 20;
      inset = 20;
      slides.draw(layout, 0, 1, []);
      expect(element.style.width).toBe('160px');
    } finally {
      restore();
    }
  });

  test('clips a wrapped previous slide out of the leading band at rest in LTR and RTL, and clears the clip while moving', () => {
    const dom = new JSDOM('<!doctype html><html><body></body></html>');
    const restore = installGlobals({
      window: dom.window,
      document: dom.window.document,
      HTMLElement: dom.window.HTMLElement,
      Element: dom.window.Element,
      Node: dom.window.Node,
    }, () => dom.window.close());
    try {
      const host = dom.window.document.createElement('div');
      dom.window.document.body.append(host);
      const slides = createSlides(
        { element: host, getClass: (name) => `mtrl-${name}` },
        {
          config: {
            prefix: 'mtrl',
            variant: 'uncontained',
            loop: true,
            snap: true,
            slides: Array.from({ length: 5 }, (_, i) => ({ title: `Slide ${i + 1}` })),
          },
          vertical: false,
          corner: '28px',
          onChange: () => {},
        },
      );
      const endless = createLayout({
        config: { prefix: 'mtrl' },
        variant: 'uncontained',
        gap: 8,
        padding: 16,
        size: 640,
        count: 5,
        reduced: false,
        loop: true,
      })!;
      expect(endless.stops.bounds).toBeNull();

      const finite = createLayout({
        config: { prefix: 'mtrl' },
        variant: 'uncontained',
        gap: 8,
        padding: 16,
        size: 640,
        count: 5,
        reduced: false,
        loop: false,
      })!;
      expect(finite.stops.bounds).not.toBeNull();

      // At stop 0 in LTR, slide 4 wraps to occurrence -1 (start = -272, width = 280 -> end = 8)
      slides.draw(endless, 0, 1, [], undefined, 16);
      const wrapped = slides.records[4]!.element!;
      const parked = slides.records[0]!.element!;
      expect(wrapped.style.clipPath).toBe('inset(0 8px 0 0)');
      expect(parked.style.clipPath).toBe('');

      // While moving (leadingBand = 0), the clip clears so the item bleeds.
      slides.draw(endless, 0, 1, [], undefined, 0);
      expect(wrapped.style.clipPath).toBe('');

      // In RTL (sign = -1), the physical clip flips to the left edge.
      slides.invalidate();
      slides.draw(endless, 0, -1, [], undefined, 16);
      expect(wrapped.style.clipPath).toBe('inset(0 0 0 8px)');
      expect(parked.style.clipPath).toBe('');
    } finally {
      restore();
    }
  });

  test('reduced-motion hero and hero-center keep all items the same size with the next item partially shown (#1573)', () => {
    for (const variant of ['hero', 'hero-center'] as const) {
      const layout = createLayout({
        config: { prefix: 'mtrl' },
        variant,
        gap: 8,
        padding: 16,
        size: 650,
        count: 4,
        reduced: true,
      })!;
      expect(layout.itemSize).toBe(602);
      const at0 = layout.place(0);
      const p0: Placement = { start: 0, inset: 0, fade: 1, offscreen: false };
      const p1: Placement = { start: 0, inset: 0, fade: 1, offscreen: false };
      const p2: Placement = { start: 0, inset: 0, fade: 1, offscreen: false };
      at0(0, p0);
      at0(1, p1);
      at0(2, p2);
      expect(p0).toEqual({ start: 0, inset: 0, fade: 1, offscreen: false });
      expect(p1).toEqual({ start: 610, inset: 0, fade: 1, offscreen: false });
      expect(p2.offscreen).toBe(true);

      // At scroll end, last item ends flush with the content box (16px trailing pad on scroller).
      const end = layout.stops.bounds![1];
      const atEnd = layout.place(end);
      const pLast: Placement = { start: 0, inset: 0, fade: 1, offscreen: false };
      atEnd(3, pLast);
      expect(pLast.start + layout.itemSize).toBe(650);
      expect(pLast.inset).toBe(0);
      expect(pLast.offscreen).toBe(false);
    }
  });

  test('contained edge items keep the 40dp minimum box width while they slide past the content edge (#1871)', () => {
    // https://m3.material.io/components/carousel/guidelines (read 2026-12-17):
    // small items are at least 40dp wide; an edge item is clipped by the
    // container's edge, never shrunk below the minimum while on screen.
    for (const variant of ['multi-browse', 'hero', 'hero-center'] as const) {
      const size = 668;
      const count = 8;
      const layout = createLayout({ config: {}, variant, gap: 8, padding: 16, size, count, reduced: false })!;
      const end = layout.stops.bounds?.[1] ?? 0;
      const out: Placement = { start: 0, inset: 0, fade: 1, offscreen: false };
      const previousLeft = new Array<number>(count).fill(Infinity);
      for (let position = 0; position <= end; position += Math.max(1, end / 120)) {
        const place = layout.place(position);
        for (let index = 0; index < count; index++) {
          place(index, out);
          const width = layout.itemSize - 2 * out.inset;
          const left = out.start + out.inset;
          const right = left + width;
          const visible = Math.min(right, size) - Math.max(left, 0);
          if (visible > 0.05) expect(width).toBeGreaterThanOrEqual(39.99);
          if (out.offscreen) expect(visible).toBeLessThanOrEqual(0.05);
          // Advancing never jumps an item's visible edge back inward, also
          // when it is wholly outside the content box (the minimum holds
          // through the exit; check-carousel-click-retarget).
          expect(left).toBeLessThanOrEqual(previousLeft[index]! + 0.05);
          previousLeft[index] = left;
        }
      }
    }
  });
});
