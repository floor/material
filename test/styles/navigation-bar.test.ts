// test/styles/navigation-bar.test.ts
//
// Horizontal active label sits inside the secondary-container pill and uses
// on-secondary-container (Compose ShortNavigationBar.kt:295), while vertical
// active label sits outside the pill and keeps secondary.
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
  css = compileString(`@use 'components/navigation-bar';`, { loadPaths: ['src/styles'], style: 'expanded' }).css.replace(/,\n/g, ', ');
});

describe('navigation bar horizontal active label stylesheet', () => {
  test('vertical active label keeps secondary and horizontal active label uses on-secondary-container', () => {
    expect(value('.mtrl-navigation-bar__item--active .mtrl-navigation-bar__label', 'color')).toBe('var(--mtrl-sys-color-secondary)');
    expect(value('.mtrl-navigation-bar--horizontal .mtrl-navigation-bar__item--active .mtrl-navigation-bar__label', 'color')).toBe(
      'var(--mtrl-sys-color-on-secondary-container)',
    );
    expect(css).toMatch(
      /@container mtrl-navigation-bar \(min-width: 600px\)[\s\S]*?\.mtrl-navigation-bar--auto \.mtrl-navigation-bar__item--active \.mtrl-navigation-bar__label\s*\{[\s\S]*?color:\s*var\(--mtrl-sys-color-on-secondary-container\);/,
    );
  });
});
