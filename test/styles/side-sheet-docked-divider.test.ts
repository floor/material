// test/styles/side-sheet-docked-divider.test.ts
//
// The docked divider against the pinned M3 side sheet token
// md.comp.sheet.side.docked.divider.color = md.sys.color.outline
// (https://m3.material.io/components/side-sheets/specs, read 2026-12-15;
// values from the pinned catalogue, read 2026-12-06).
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
  css = compileString(`@use 'components/side-sheet';`, { loadPaths: ['src/styles'], style: 'expanded' }).css.replace(/,\n/g, ', ');
});

describe('docked side sheet divider stylesheet', () => {
  test('the divider is a 1px line in md.sys.color.outline', () => {
    expect(value('.mtrl-side-sheet--standard .mtrl-side-sheet__divider', 'position')).toBe('absolute');
    expect(value('.mtrl-side-sheet--standard .mtrl-side-sheet__divider', 'width')).toBe('1px');
    expect(value('.mtrl-side-sheet--standard .mtrl-side-sheet__divider', 'background-color')).toBe('var(--mtrl-sys-color-outline)');
  });

  test('the divider follows the inner edge for start and end placements', () => {
    expect(value('.mtrl-side-sheet--standard.mtrl-side-sheet--end .mtrl-side-sheet__divider', 'inset-inline-start')).toBe('0');
    expect(value('.mtrl-side-sheet--standard.mtrl-side-sheet--start .mtrl-side-sheet__divider', 'inset-inline-end')).toBe('0');
  });
});
