// test/styles/navigation-bar.test.ts
//
// Navigation bar horizontal item width (issue #1422): items share the full
// width of the growing bar equally in horizontal layout, while `auto` stays
// vertical under 600px.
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

describe('navigation bar stylesheet', () => {
  test('horizontal and vertical items share the full bar width equally', () => {
    expect(value('.mtrl-navigation-bar__items', 'padding-inline')).toBe('0');
    expect(value('.mtrl-navigation-bar__item', 'flex')).toBe('1 1 0');
    expect(css).not.toContain('--mtrl-navigation-bar-count');
    expect(value('.mtrl-navigation-bar--horizontal .mtrl-navigation-bar__items', 'padding-inline')).toBeUndefined();
  });

  test('auto switches from vertical to horizontal at 600px', () => {
    expect(value('.mtrl-navigation-bar--vertical .mtrl-navigation-bar__content, .mtrl-navigation-bar--auto .mtrl-navigation-bar__content', 'flex-direction')).toBe('column');
    expect(css).toMatch(/@container mtrl-navigation-bar \(min-width: 600px\)[\s\S]*?\.mtrl-navigation-bar--auto \.mtrl-navigation-bar__content\s*\{[\s\S]*?flex-direction:\s*row;/);
  });
});
