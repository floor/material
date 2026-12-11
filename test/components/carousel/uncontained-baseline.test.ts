/**
 * The shared carousel layout stays the uniform one when no item sets its own width.
 *
 * The owner-approved feel baseline 88ddf40f0 is not in this repository's history.
 * The stand-in is the uniform `uncontained` function at next d7b298b76, which this
 * change leaves byte-identical. Its source is pinned below, and every sampled
 * config is checked against the geometry that function returns: item size, pitch,
 * snap points and loop wrap.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, test } from "bun:test";
import { createLayout, type Layout, type LayoutOptions } from "../../../src/components/carousel/engine/geometry";
import { CAROUSEL_DEFAULTS, CAROUSEL_VARIANTS } from "../../../src/components/carousel/constants";

const UNCONTAINED_SOURCE = `const uncontained = ({ config, gap, padding, size, count, loop }: LayoutOptions): Layout => {
  const itemSize = config.itemWidth ?? CAROUSEL_DEFAULTS.ITEM_WIDTH;
  const pitch = itemSize + gap;
  const endless = !!loop && count * pitch >= size + itemSize;
  // The uncontained default pads the start only. Explicit padding stays symmetric.
  const end = Math.max(0, padding + count * pitch + (config.padding ?? 0) - gap - size);
  const snaps = (): number[] => Array.from({ length: count }, (_, i) => i === count - 1 ? end : Math.min(i * pitch, end));
  return {
    itemSize,
    stops: endless ? endlessStops(count, pitch) : finiteStops(snaps(), end, pitch),
    range: (position) => endless
      ? between((position - padding - itemSize) / pitch, (position - padding + size) / pitch, count)
      : [Math.floor((position - padding) / pitch) - OVERSCAN, Math.floor((position - padding + size) / pitch) + OVERSCAN],
    place: (position) => (occurrence, out) => {
      out.start = padding + occurrence * pitch - position;
      out.inset = 0;
      out.fade = 1;
      out.offscreen = false;
    },
  };
}`;

const variants = Object.values(CAROUSEL_VARIANTS);
const counts = [1, 3, 6];
const sizes = [320, 800];
const itemWidths = [undefined, 200, 360] as const;
const loops = [false, true];
const reduced = [false, true];
const authoredPadding = [undefined, 16] as const;

const optionsFor = (
  variant: LayoutOptions["variant"],
  count: number,
  size: number,
  itemWidth: number | undefined,
  loop: boolean,
  isReduced: boolean,
  padding: number | undefined,
): LayoutOptions => ({
  config: { variant, ...(itemWidth === undefined ? {} : { itemWidth }), ...(padding === undefined ? {} : { padding }) },
  variant,
  gap: variant === CAROUSEL_VARIANTS.FULL_SCREEN ? CAROUSEL_DEFAULTS.GAP_FULL_SCREEN : CAROUSEL_DEFAULTS.GAP,
  padding: padding ?? CAROUSEL_DEFAULTS.PADDING,
  size,
  count,
  reduced: isReduced,
  loop,
});

/** The uniform uncontained geometry, copied from the pinned function. */
const uniform = (options: LayoutOptions) => {
  const itemSize = options.config.itemWidth ?? CAROUSEL_DEFAULTS.ITEM_WIDTH;
  const pitch = itemSize + options.gap;
  const endless = !!options.loop && options.count * pitch >= options.size + itemSize;
  const end = Math.max(0, options.padding + options.count * pitch + (options.config.padding ?? 0) - options.gap - options.size);
  const snaps = Array.from({ length: options.count }, (_, index) =>
    index === options.count - 1 ? end : Math.min(index * pitch, end));
  return { itemSize, pitch, endless, end, snaps };
};

const sample = (layout: Layout, count: number): { itemSize: number; bounds: Layout["stops"]["bounds"]; of: number[]; indexAt: number[] } => {
  const near = 0;
  return {
    itemSize: layout.itemSize,
    bounds: layout.stops.bounds,
    of: Array.from({ length: count }, (_, index) => layout.stops.of(index, near)),
    indexAt: Array.from({ length: count }, (_, index) => layout.stops.indexAt(layout.stops.of(index, near), index)),
  };
};

describe("uncontained layout baseline", () => {
  test("the uniform uncontained function is the one at next d7b298b76", () => {
    const source = readFileSync(resolve(import.meta.dir, "../../../src/components/carousel/engine/geometry.ts"), "utf8");
    expect(source.includes(UNCONTAINED_SOURCE)).toBe(true);
  });

  test("a shared item width matches the uniform item size, pitch, snaps and loop wrap", () => {
    for (const count of counts) {
      for (const size of sizes) {
        for (const itemWidth of itemWidths) {
          for (const loop of loops) {
            for (const isReduced of reduced) {
              for (const padding of authoredPadding) {
                const options = optionsFor(CAROUSEL_VARIANTS.UNCONTAINED, count, size, itemWidth, loop, isReduced, padding);
                const layout = createLayout(options);
                const expected = uniform(options);
                expect(layout).not.toBeNull();
                expect(layout!.itemSize).toBe(expected.itemSize);
                if (expected.endless) {
                  expect(layout!.stops.bounds).toBeNull();
                  const pitch = expected.pitch;
                  for (let index = 0; index < count; index++) {
                    const stop = layout!.stops.of(index, index * pitch);
                    expect(stop).toBeCloseTo(index * pitch);
                    expect(layout!.stops.indexAt(stop, index)).toBe(index % count);
                    const wrapped = layout!.stops.of(index, stop + count * pitch);
                    expect(wrapped).toBeCloseTo(stop + count * pitch);
                    expect(layout!.stops.indexAt(wrapped, index)).toBe(index % count);
                  }
                } else {
                  expect(layout!.stops.bounds).toEqual([0, expected.end]);
                  for (let index = 0; index < count; index++) {
                    expect(layout!.stops.of(index, 0)).toBeCloseTo(expected.snaps[index]!);
                  }
                }
              }
            }
          }
        }
      }
    }
  });

  test("other layouts ignore a per-item width list", () => {
    for (const variant of variants) {
      if (variant === CAROUSEL_VARIANTS.UNCONTAINED) continue;
      for (const count of counts) {
        for (const size of sizes) {
          for (const itemWidth of itemWidths) {
            for (const loop of loops) {
              for (const isReduced of reduced) {
                const options = optionsFor(variant, count, size, itemWidth, loop, isReduced, undefined);
                const plain = createLayout(options);
                const shared = itemWidth ?? CAROUSEL_DEFAULTS.ITEM_WIDTH;
                const withWidths = createLayout({ ...options, widths: Array.from({ length: count }, () => shared) });
                expect(plain === null).toBe(withWidths === null);
                if (!plain || !withWidths) continue;
                expect(sample(withWidths, count)).toEqual(sample(plain, count));
              }
            }
          }
        }
      }
    }
  });

  test("mixed uncontained widths keep one mounted copy of each visible item", () => {
    const widths = [240, 120, 360, 180];
    const layout = createLayout({
      config: { variant: CAROUSEL_VARIANTS.UNCONTAINED },
      variant: CAROUSEL_VARIANTS.UNCONTAINED,
      gap: 8,
      padding: 16,
      size: 1000,
      count: widths.length,
      reduced: false,
      loop: true,
      widths,
    });
    expect(layout).not.toBeNull();
    const [first, last] = layout!.range(0);
    const indexes = new Set<number>();
    for (let occurrence = first; occurrence <= last; occurrence++) {
      const index = ((occurrence % widths.length) + widths.length) % widths.length;
      expect(indexes.has(index)).toBe(false);
      indexes.add(index);
    }
    expect([...indexes].sort()).toEqual([0, 1, 2, 3]);
    const place = layout!.place(0);
    const placement = { start: 0, inset: 0, fade: 1, offscreen: false, size: 0 };
    place(0, placement);
    expect(placement.start).toBe(16);
    expect(placement.size).toBe(240);
  });
});
