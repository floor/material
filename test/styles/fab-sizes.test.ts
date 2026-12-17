import { beforeAll, expect, test } from 'bun:test';
import { compileString } from 'sass';
import { corner } from '../utils/corner';
import { FAB_SIZES, FAB_ICON_SIZES, FAB_CLASSES } from '../../src/components/fab/constants';
import { createBaseConfig, getElementConfig } from '../../src/components/fab/config';

// FabSmallTokens.kt, FabBaselineTokens.kt, FabMediumTokens.kt, FabLargeTokens.kt.
let css: string;
const value = (selector: string, property: string) =>
  Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
    .filter(([, selectors]) => selectors.split(',').some(s => s.trim() === selector))
    .flatMap(([, , declarations]) => Array.from(declarations.matchAll(/([\w-]+):\s*([^;]+);/g)))
    .filter(([, name]) => name === property).map(([, , result]) => result.trim()).pop();
beforeAll(() => { css = compileString("@use 'components/fab';", { loadPaths: ['src/styles'] }).css.replace(/\/\*[\s\S]*?\*\//g, ''); });
for (const [size, container, icon, radius] of [
  ['small', 40, 24, 12], ['default', 56, 24, 16], ['medium', 80, 28, 20], ['large', 96, 36, 28],
] as const) {
  test(`${size} FAB dimensions, icon, corner and constants`, () => {
    const root = size === 'default' ? '.mtrl-fab' : `.mtrl-fab--${size}`;
    expect(value(root, 'width')).toBe(`${container}px`);
    expect(value(root, 'height')).toBe(`${container}px`);
    expect(value(root, 'border-radius')).toBe(corner(radius));
    const iconRoot = size === 'default' || size === 'small' ? '.mtrl-fab__icon' : `${root} .mtrl-fab__icon`;
    const iconSize = size === 'large' ? `var(--mtrl-compat-large-fab-icon-size, ${icon}px)` : `${icon}px`;
    for (const selector of [iconRoot, `${iconRoot} svg`]) {
      expect(value(selector, 'width')).toBe(iconSize);
      expect(value(selector, 'height')).toBe(iconSize);
    }
    const key = size.toUpperCase() as keyof typeof FAB_SIZES;
    expect(FAB_SIZES[key]).toBe(size);
    expect(FAB_ICON_SIZES[key]).toBe(`${icon}px`);
    const config = createBaseConfig({ size, ariaLabel: 'Compose' });
    expect(JSON.stringify(getElementConfig(config))).toContain(`fab--${size}`);
  });
}

// 3.19.0 restores the baseline 40dp small FAB (not recommended in Expressive; #1662)
test("baseline small FAB constants and class are exposed", () => {
  expect(css).toMatch(/\.mtrl-fab--small\b/);
  expect(FAB_SIZES.SMALL).toBe('small');
  expect(FAB_ICON_SIZES.SMALL).toBe('24px');
  expect(FAB_CLASSES.SMALL).toBe('fab--small');
});
