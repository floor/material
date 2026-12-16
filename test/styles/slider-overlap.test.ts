// test/styles/slider-overlap.test.ts
//
// Slider with-overlap handle outline against the pinned M3 tokens:
// md.comp.slider.with-overlap.handle.outline.width = 1dp and .color =
// md.sys.color.on-primary (https://m3.material.io/components/sliders/specs,
// read 2026-12-15; values from the pinned catalogue, read 2026-12-06).
import { describe, test, expect, beforeAll } from 'bun:test';
import { compileString } from 'sass';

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
  css = compileString(`@use 'components/slider';`, { loadPaths: ['src/styles'], style: 'expanded' }).css.replace(/,\n/g, ', ');
});

describe('slider overlap outline stylesheet', () => {
  test('an overlapped handle paints a 1px outline in on-primary around its ink', () => {
    const selector = '.mtrl-slider--overlap .mtrl-slider__handle:not(:focus-visible)::before';
    expect(value(selector, 'outline')).toBe('1px solid var(--mtrl-sys-color-on-primary)');
    expect(value(selector, 'outline-offset')).toBe('0');
  });
});
