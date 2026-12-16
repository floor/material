// test/styles/slider-active-stop.test.ts
//
// The active/selected slider stop indicator against the pinned M3 tokens:
// md.comp.slider.active.stop-indicator.container.color = on-primary, .opacity = 1,
// disabled.active.stop-indicator.container.color = inverse-on-surface,
// stop-indicator.color-selected = on-primary and disabled.stop-indicator.color-selected
// = inverse-on-surface (https://m3.material.io/components/sliders/specs, read
// 2026-12-16; values from the pinned catalogue, read 2026-12-06).
import { describe, test, expect, beforeAll } from 'bun:test';
import { compileString } from 'sass';

const root = '.mtrl-slider';
let css = '';
const value = (selector: string, property: string) =>
  Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
    .filter(([, selectors]) => selectors.split(',').some(s => s.trim() === selector))
    .flatMap(([, , declarations]) => Array.from(declarations.matchAll(/([\w-]+):\s*([^;]+);/g)))
    .filter(([, name]) => name === property)
    .map(([, , result]) => result.trim()).pop();

beforeAll(() => {
  css = compileString("@use 'components/slider';", { loadPaths: ['src/styles'] }).css.replace(/\/\*[\s\S]*?\*\//g, '');
});

describe('slider active stop indicator stylesheet', () => {
  test('the active stop has its own enabled colour and opacity', () => {
    expect(value(root, '--mtrl-slider-active-stop-color')).toBe('var(--mtrl-sys-color-on-primary)');
    expect(value(root, '--mtrl-slider-active-stop-opacity')).toBe('1');
    expect(value(root, '--mtrl-slider-stop-opacity')).toBe('1');
    expect(value(`${root}__dot`, 'background')).toBe('var(--mtrl-slider-stop-color)');
    expect(value(`${root}__dot`, 'opacity')).toBe('var(--mtrl-slider-stop-opacity)');
    expect(value(`${root}__dot--active`, 'background')).toBe('var(--mtrl-slider-active-stop-color)');
    expect(value(`${root}__dot--active`, 'opacity')).toBe('var(--mtrl-slider-active-stop-opacity)');
  });

  test('the disabled active stop has inverse-on-surface at 0.38 while the inactive stop stays on-surface', () => {
    const disabled = `${root}--disabled`;
    expect(value(disabled, '--mtrl-slider-stop-color')).toBe('var(--mtrl-sys-color-on-surface)');
    expect(value(disabled, '--mtrl-slider-stop-opacity')).toBe('0.38');
    expect(value(disabled, '--mtrl-slider-active-stop-color')).toBe('var(--mtrl-sys-color-inverse-on-surface)');
    expect(value(disabled, '--mtrl-slider-active-stop-opacity')).toBe('0.38');
  });

  test('the colour variants pair their active stop with their own on-colour', () => {
    for (const color of ['secondary', 'tertiary', 'error']) {
      expect(value(`${root}--${color}`, '--mtrl-slider-active-stop-color')).toBe(`var(--mtrl-sys-color-on-${color})`);
    }
  });
});
