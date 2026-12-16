// test/styles/top-app-bar-subtitle.test.ts
//
// The native top app bar subtitle typography against the M3 tokens:
// md.comp.app-bar.small.subtitle.font = label-medium,
// md.comp.app-bar.medium.subtitle.font = label-large,
// md.comp.app-bar.large.subtitle.font = title-medium, and the common
// OnSurfaceVariant subtitle color (https://m3.material.io/components/top-app-bar/specs,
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

const smallBase = '.mtrl-top-app-bar:not(.mtrl-top-app-bar--center, .mtrl-top-app-bar--medium, .mtrl-top-app-bar--large, .mtrl-top-app-bar--medium-flexible, .mtrl-top-app-bar--large-flexible)';
const smallGrid = `${smallBase}:has(> .mtrl-top-app-bar__subtitle:not([hidden]))`;
const mediumSubtitle = '.mtrl-top-app-bar--medium .mtrl-top-app-bar__subtitle';
const largeSubtitle = '.mtrl-top-app-bar--large .mtrl-top-app-bar__subtitle';
const mediumWith = '.mtrl-top-app-bar--medium:has(.mtrl-top-app-bar__subtitle:not([hidden]))';
const largeWith = '.mtrl-top-app-bar--large:has(.mtrl-top-app-bar__subtitle:not([hidden]))';
const rowWith = '.mtrl-top-app-bar__row:has(> .mtrl-top-app-bar__subtitle:not([hidden]))';

beforeAll(() => {
  css = compileString(`@use 'components/top-app-bar';`, { loadPaths: ['src/styles'], style: 'expanded' }).css.replace(/,\n/g, ', ');
});

describe('top app bar subtitle stylesheet', () => {
  test('the subtitle takes the common OnSurfaceVariant role', () => {
    expect(value('.mtrl-top-app-bar__subtitle', 'color')).toBe('var(--mtrl-sys-color-on-surface-variant)');
  });

  test('small subtitle is label-medium and stacks below the headline', () => {
    expect(value(`${smallBase} .mtrl-top-app-bar__subtitle`, 'font-size')).toBe('12px');
    expect(value(`${smallBase} .mtrl-top-app-bar__subtitle`, 'line-height')).toBe('16px');
    expect(value(`${smallBase} .mtrl-top-app-bar__subtitle`, 'letter-spacing')).toBe('0.5px');
    expect(value(`${smallBase} .mtrl-top-app-bar__subtitle`, 'font-weight')).toBe('500');
    expect(value(smallGrid, 'display')).toBe('grid');
    expect(value(`${smallGrid} .mtrl-top-app-bar__headline`, 'grid-row')).toBe('1');
    expect(value(`${smallGrid} .mtrl-top-app-bar__subtitle`, 'grid-row')).toBe('2');
  });

  test('medium subtitle is label-large below the headline and the bar grows from 112dp', () => {
    expect(value(mediumSubtitle, 'font-size')).toBe('14px');
    expect(value(mediumSubtitle, 'line-height')).toBe('20px');
    expect(value(mediumSubtitle, 'letter-spacing')).toBe('0.1px');
    expect(value(mediumSubtitle, 'font-weight')).toBe('500');
    expect(value(mediumWith, 'height')).toBe('auto');
    expect(value(mediumWith, 'min-height')).toBe('112px');
    expect(value(`${mediumWith} ${rowWith}`, 'flex-direction')).toBe('column');
    expect(value(`${mediumWith} .mtrl-top-app-bar__headline`, 'margin-bottom')).toBe('0');
  });

  test('large subtitle is title-medium below the headline and the bar grows from 152dp', () => {
    expect(value(largeSubtitle, 'font-size')).toBe('16px');
    expect(value(largeSubtitle, 'line-height')).toBe('24px');
    expect(value(largeSubtitle, 'letter-spacing')).toBe('0.15px');
    expect(value(largeSubtitle, 'font-weight')).toBe('500');
    expect(value(largeWith, 'height')).toBe('auto');
    expect(value(largeWith, 'min-height')).toBe('152px');
    expect(value(`${largeWith} ${rowWith}`, 'flex-direction')).toBe('column');
    expect(value(`${largeWith} .mtrl-top-app-bar__headline`, 'margin-bottom')).toBe('0');
  });

  test('the standard inset layout keeps the subtitle in the headline lane', () => {
    const standard = '.mtrl-top-app-bar:not([data-inset-layout=wide]):is(.mtrl-top-app-bar--medium, .mtrl-top-app-bar--large):not(:where(.mtrl-top-app-bar--scrolled.mtrl-top-app-bar--compressible)) .mtrl-top-app-bar__subtitle';
    expect(value(standard, 'margin-inline')).toBe('0');
  });
});
