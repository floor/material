// test/styles/carousel.test.ts
//
// The carousel stylesheet against the component's DOM and the M3 specs.
import { describe, test, expect, beforeAll } from 'bun:test';
import { compileString } from 'sass';
import { corner } from '../utils/corner';

let css = '';

const rules = (selector: string): string[] => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return Array.from(css.matchAll(new RegExp(`(^|\\n)${escaped}\\s*\\{([^}]*)\\}`, 'g')), (m) => m[2]);
};

const value = (selector: string, property: string): string | undefined =>
  rules(selector)
    .map((block) => block.match(new RegExp(`(?:^|;|\\n)\\s*${property}\\s*:\\s*([^;]+);`))?.[1].trim())
    .filter((v): v is string => v !== undefined)
    .pop();

beforeAll(() => {
  css = compileString(`@use 'components/carousel';`, { loadPaths: ['src/styles'], style: 'expanded' }).css.replace(/,\n/g, ', ');
});

describe('carousel stylesheet', () => {
  test('styles the current DOM only', () => {
    expect(css).toContain('.mtrl-carousel__scroller');
    expect(css).toContain('.mtrl-carousel__item');
    expect(css).not.toContain('.mtrl-carousel__snap');
    expect(css).not.toContain('.mtrl-carousel-slide');
    expect(css).not.toContain('.mtrl-carousel-show-all');
    expect(css).not.toMatch(/#1967d2/i);
  });

  test('the carousel moves its slides itself: no scroll range, scrollbar or snapping is styled, a drag shows its cursor', () => {
    expect(css).not.toMatch(/scroll-snap|scrollbar|overscroll|data-settling|sticky/);
    expect(value('.mtrl-carousel__scroller', 'overflow-x')).toBeUndefined();
    expect(value('.mtrl-carousel--vertical .mtrl-carousel__scroller', 'overflow-y')).toBeUndefined();
    expect(value('.mtrl-carousel__scroller', 'cursor')).toBe('grab');
    expect(value('.mtrl-carousel[data-dragging] .mtrl-carousel__scroller', 'cursor')).toBe('grabbing');
  });

  test('contained layouts pad both inline sides of the strip', () => {
    // Specs read 2026-12-11: https://m3.material.io/components/carousel/specs
    // Leading and trailing padding are 16dp on both sides at once.
    const scroller = '.mtrl-carousel:not(.mtrl-carousel--full-screen):not(.mtrl-carousel--uncontained) .mtrl-carousel__scroller';
    expect(value(scroller, 'box-sizing')).toBe('border-box');
    expect(value(scroller, 'padding-inline')).toBe('var(--mtrl-carousel-padding, 16px)');
  });

  test('every layout except full-screen pads the block edges by 8dp, inside the height', () => {
    // Specs read 2026-11-27: https://m3.material.io/components/carousel/specs
    expect(value('.mtrl-carousel:not(.mtrl-carousel--full-screen)', 'padding-block')).toBe('8px');
    expect(value('.mtrl-carousel:not(.mtrl-carousel--full-screen)', 'box-sizing')).toBe('border-box');
  });

  test('a hovered item rises to elevation level 1 and rests flat', () => {
    // Specs read 2026-12-11: https://m3.material.io/components/carousel/specs
    // md.comp.carousel-item.hover.container.elevation is Level1. Rest stays Level0.
    expect(value('.mtrl-carousel__item', 'box-shadow')).toBeUndefined();
    expect(value('.mtrl-carousel__item:hover', 'box-shadow')).toBe('0px 1px 2px rgba(0, 0, 0, 0.3), 0px 1px 3px 1px rgba(0, 0, 0, 0.15)');
  });

  test('items paint the on-surface state layers', () => {
    // Specs read 2026-12-11: https://m3.material.io/components/carousel/specs
    // Hover 0.08, focus 0.10, pressed 0.10, on-surface.
    expect(value('.mtrl-carousel__item:hover::before', 'opacity')).toBe('0.08');
    expect(value('.mtrl-carousel__item:hover::before', 'background-color')).toBe('var(--mtrl-sys-color-on-surface)');
    expect(value('.mtrl-carousel__item:focus-visible::before', 'opacity')).toBe('0.1');
    expect(value('.mtrl-carousel__item:active:not(:has(> .mtrl-ripple))::before', 'opacity')).toBe('0.1');
  });

  test('items use the surface colour', () => {
    // Specs read 2026-12-11: https://m3.material.io/components/carousel/specs
    // md.comp.carousel-item.container.color is Surface.
    expect(value('.mtrl-carousel__item', 'background-color')).toBe('var(--mtrl-sys-color-surface)');
  });

  test('the focus ring sits 2px outside the item', () => {
    // Specs read 2026-12-11: https://m3.material.io/components/carousel/specs
    // md.comp.carousel-item.focus.indicator.outline.offset is the 2dp outer offset.
    expect(value('.mtrl-carousel__item:focus-visible', 'outline')).toBe('3px solid var(--mtrl-sys-color-secondary)');
    expect(value('.mtrl-carousel__item:focus-visible', 'outline-offset')).toBe('2px');
  });

  test('items take the 28dp corner', () => {
    expect(value('.mtrl-carousel__item', 'border-radius')).toBe(`var(--mtrl-carousel-corner, ${corner(28)})`);
  });

  test('a full-screen item is square unless a corner is set', () => {
    // Specs read 2026-12-11: https://m3.material.io/components/carousel/specs
    // The full-screen table has no corner radius. The square default is the
    // none shape token, not a literal 0px.
    expect(value('.mtrl-carousel--vertical .mtrl-carousel__item', 'border-radius')).toBe('var(--mtrl-carousel-corner, var(--mtrl-sys-shape-corner-none, 0))');
  });

  test('text over the image fades with the item size', () => {
    expect(value('.mtrl-carousel__content', 'opacity')).toBe('var(--mtrl-carousel-fade, 1)');
    expect(value('.mtrl-carousel__content', 'background')).toContain('var(--mtrl-sys-color-scrim)');
  });
});
