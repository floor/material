// test/styles/bottom-app-bar.test.ts
//
// The baseline bottom app bar keeps one 80dp height with and without a FAB.
// Material 3 Toolbars specs give the plain bar md.comp.bottom-app-bar.container.height
// 80dp and deprecate md.comp.bottom-app-bar.with-fab.container.height (72dp)
// with "use md.comp.bottom-app-bar.container.height instead":
// https://m3.material.io/components/toolbars/specs (read 2026-12-27).
import { describe, test, expect, beforeAll } from 'bun:test';
import { compileString } from 'sass';

let css = '';
let preupgrade = '';

const rules = (source: string, selector: string): string[] => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return Array.from(source.matchAll(new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`, 'g')), (m) => m[2]);
};

const value = (source: string, selector: string, property: string): string | undefined =>
  rules(source, selector)
    .map((block) => block.match(new RegExp(`(?:^|;|\\n)\\s*${property}\\s*:\\s*([^;]+);`))?.[1].trim())
    .filter((v): v is string => v !== undefined)
    .pop();

beforeAll(() => {
  const options = { loadPaths: ['src/styles'], style: 'expanded' as const };
  css = compileString(`@use 'components/bottom-app-bar';`, options).css;
  preupgrade = compileString(`@use 'elements/bottom-app-bar';`, options).css;
});

describe('bottom app bar stylesheet', () => {
  test('the bar is 80px with and without a FAB', () => {
    expect(value(css, '.mtrl-bottom-app-bar', 'height')).toBe('80px');
    expect(value(css, '.mtrl-bottom-app-bar--with-fab', 'height')).toBe('80px');
    expect(css).not.toContain('height: 72px');
  });

  test('the plain end inset is unchanged', () => {
    expect(value(css, '.mtrl-bottom-app-bar:not(.mtrl-bottom-app-bar--with-fab, .mtrl-bottom-app-bar-toolbar)', 'padding-inline'))
      .toBe('4px var(--mtrl-compat-bottom-app-bar-plain-end, 4px)');
  });

  test('the pre-upgrade bar reserves the same 80px box with a FAB', () => {
    const hostHeights = rules(preupgrade, 'm-bottom-app-bar:not(:defined)')
      .map((block) => block.match(/height\s*:\s*([^;]+);/)?.[1].trim())
      .filter((height): height is string => height !== undefined);
    expect(hostHeights).toEqual(['80px', '0']);
    expect(value(preupgrade, 'm-bottom-app-bar:not(:defined)::before', 'height')).toBe('80px');
    expect(preupgrade).not.toContain('height: 72px');
    expect(preupgrade).not.toContain(":has(> [slot=fab])::before");
  });
});
