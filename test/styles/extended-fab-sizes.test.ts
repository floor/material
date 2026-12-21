import { beforeAll, expect, test } from 'bun:test';
import { compileString } from 'sass';
import { corner } from '../utils/corner';
import { createBaseConfig } from '../../src/components/extended-fab/config';
import { EXTENDED_FAB_SIZES } from '../../src/components/extended-fab/constants';

// ExtendedFabSmall/Medium/LargeTokens.kt; Android efab_tokens.xml typography.
let css: string;
const value = (selector: string, property: string) =>
  Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
    .filter(([, selectors]) => selectors.split(',').some(s => s.trim() === selector))
    .flatMap(([, , declarations]) => Array.from(declarations.matchAll(/([\w-]+):\s*([^;]+);/g)))
    .filter(([, name]) => name === property).map(([, , result]) => result.trim()).pop();
const root = '.mtrl-extended-fab';
beforeAll(() => { css = compileString("@use 'components/extended-fab';", { loadPaths: ['src/styles'] }).css.replace(/\/\*[\s\S]*?\*\//g, ''); });
for (const [size, height, icon, padding, gap, radius, fontSize, lineHeight, weight] of [
  ['small',56,24,16,8,16,16,24,500],
  ['medium',80,28,26,12,20,22,28,400],
  ['large',96,36,28,16,28,24,32,400],
] as const) {
  test(`${size}: expressive dimensions and label type`, () => {
    const selector = `${root}--${size}`;
    for (const [name, expected] of [['height', height], ['padding', padding]]) {
      expect(value(selector, `--mtrl-extended-fab-${name}`)).toBe(`${expected}px`);
    }
    expect(value(selector, '--mtrl-extended-fab-icon-size')).toBe(
      size === 'large' ? `var(--mtrl-compat-large-fab-icon-size, ${icon}px)` : `${icon}px`,
    );
    expect(value(selector, '--mtrl-extended-fab-gap')).toBe(
      size === 'small' ? `${gap}px` : `var(--mtrl-compat-extended-fab-${size}-gap, ${gap}px)`,
    );
    expect(value(selector, '--mtrl-extended-fab-radius')).toBe(corner(radius));
    expect(value(`${selector} ${root}__text`, 'font-size')).toBe(`${fontSize}px`);
    expect(value(`${selector} ${root}__text`, 'line-height')).toBe(`${lineHeight}px`);
    expect(value(`${selector} ${root}__text`, 'font-weight')).toBe(String(weight));
    expect(EXTENDED_FAB_SIZES[size.toUpperCase() as keyof typeof EXTENDED_FAB_SIZES]).toBe(size);
  });
}
test('small is the configuration default and fallback geometry', () => {
  expect(createBaseConfig().size).toBe('small');
  expect(value(root, 'height')).toBe('var(--mtrl-extended-fab-height, 56px)');
  // At rest the size's padding; compact, (height - icon) / 2 centres the icon in the FAB box.
  expect(value(root, 'padding-block')).toBe('0');
  expect(value(root, 'padding-inline')).toBe('calc(var(--mtrl-extended-fab-padding, 16px) * var(--mtrl-extended-fab-compact, 1) + calc((var(--mtrl-extended-fab-height, 56px) - var(--mtrl-extended-fab-icon-size, 24px)) / 2) * (1 - var(--mtrl-extended-fab-compact, 1)))');
  expect(value(root, 'gap')).toBe('var(--mtrl-extended-fab-compact, var(--mtrl-extended-fab-gap, 8px))');
  expect(value(`${root}__text`, 'font-size')).toBe('16px');
  expect(value(`${root}__text`, 'margin')).toBe('0');
  expect(css).not.toContain('margin-left: 12px');
});
test('icon wrapper and SVG follow the size without extra padding', () => {
  for (const selector of [`${root}__icon`, `${root}__icon svg`]) {
    expect(value(selector, 'width')).toBe('var(--mtrl-extended-fab-icon-size, 24px)');
    expect(value(selector, 'height')).toBe('var(--mtrl-extended-fab-icon-size, 24px)');
  }
  expect(value(`${root}__icon`, 'padding')).toBe('0');
});
test('collapsed uses the corresponding FAB box with no residual spacing or icon scaling', () => {
  const selector = `${root}--collapsed`;
  // Explicit collapse and the rail's inherited presentation share zero
  // width/spacing; min-width keeps each size at its corresponding FAB box.
  expect(value(selector, '--mtrl-extended-fab-compact')).toBe('0');
  // The width stays `auto`: the label track (0fr to 1fr) and the gap carry the
  // change, so it interpolates in both directions.
  expect(value(selector, '--mtrl-extended-fab-label-track')).toBe('0fr');
  expect(value(root, 'width')).toBe('auto');
  expect(value(root, 'min-width')).toBe('var(--mtrl-extended-fab-height, 56px)');
  expect(value(`${root}--fluid`, 'width')).toBe('var(--mtrl-extended-fab-compact, 100%)');
  expect(value(`${selector} ${root}__icon`, 'transform')).toBe('scale(1)');
  expect(value(`${root}__text`, 'grid-template-columns')).toBe('minmax(0, var(--mtrl-extended-fab-label-track, 1fr))');
  expect(value(`${root}__text`, 'max-width')).toBe('280px');
  expect(value(`${root}__text`, 'opacity')).toBe('var(--mtrl-extended-fab-compact, 1)');
});
test('baseline: M3 baseline dimensions, asymmetric trailing padding, and LabelLarge type', () => {
  const selector = `${root}--baseline`;
  expect(value(selector, '--mtrl-extended-fab-height')).toBe('56px');
  expect(value(selector, '--mtrl-extended-fab-icon-size')).toBe('24px');
  expect(value(selector, '--mtrl-extended-fab-padding')).toBe('16px');
  expect(value(selector, '--mtrl-extended-fab-gap')).toBe('12px');
  expect(value(selector, '--mtrl-extended-fab-radius')).toBe(corner(16));
  expect(value(selector, 'padding-inline-end')).toBe('calc(20px * var(--mtrl-extended-fab-compact, 1) + calc((var(--mtrl-extended-fab-height, 56px) - var(--mtrl-extended-fab-icon-size, 24px)) / 2) * (1 - var(--mtrl-extended-fab-compact, 1)))');
  expect(value(`${selector} ${root}__text`, 'font-size')).toBe('14px');
  expect(value(`${selector} ${root}__text`, 'line-height')).toBe('20px');
  expect(value(`${selector} ${root}__text`, 'font-weight')).toBe('500');
  expect(value(`${selector} ${root}__text`, 'letter-spacing')).toBe('0.1px');
  expect(EXTENDED_FAB_SIZES.BASELINE).toBe('baseline');
});
