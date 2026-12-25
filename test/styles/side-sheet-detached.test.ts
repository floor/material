// test/styles/side-sheet-detached.test.ts
//
// The detached side sheet geometry against the M3 specs:
// margins 16dp when detached and md.comp.sheet.side.detached.container.shape
// = md.sys.shape.corner.large (https://m3.material.io/components/side-sheets/specs,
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
  css = compileString(`@use 'components/side-sheet';`, { loadPaths: ['src/styles'], style: 'expanded' }).css.replace(/,\n/g, ', ');
});

describe('detached side sheet stylesheet', () => {
  test('the container sits 16dp inside every screen edge with CornerLarge corners', () => {
    expect(value('.mtrl-side-sheet--detached .mtrl-side-sheet__container', 'position')).toBe('absolute');
    expect(value('.mtrl-side-sheet--detached .mtrl-side-sheet__container', 'inset-block')).toBe('16px');
    expect(value('.mtrl-side-sheet--detached .mtrl-side-sheet__container', 'border-radius')).toBe('var(--mtrl-sys-shape-corner-large, 16px)');
    expect(value('.mtrl-side-sheet--detached .mtrl-side-sheet__container', 'transform')).toBe('none');
  });

  test('the closed slide clears the 16dp inset and the open state returns it', () => {
    expect(value('.mtrl-side-sheet--detached.mtrl-side-sheet--end .mtrl-side-sheet__container', 'inset-inline-end')).toBe('calc(-1 * (var(--mtrl-side-sheet-width, 256px) + 16px))');
    expect(value('.mtrl-side-sheet--detached.mtrl-side-sheet--start .mtrl-side-sheet__container', 'inset-inline-start')).toBe('calc(-1 * (var(--mtrl-side-sheet-width, 256px) + 16px))');
    expect(value('.mtrl-side-sheet--detached.mtrl-side-sheet--open.mtrl-side-sheet--end .mtrl-side-sheet__container', 'inset-inline-end')).toBe('16px');
    expect(value('.mtrl-side-sheet--detached.mtrl-side-sheet--open.mtrl-side-sheet--start .mtrl-side-sheet__container', 'inset-inline-start')).toBe('16px');
  });

  test('modal and standard detached containers round all four corners', () => {
    expect(value('.mtrl-side-sheet--detached .mtrl-side-sheet__container', 'border-radius')).toBe('var(--mtrl-sys-shape-corner-large, 16px)');
    // No variant+placement rule overrides the detached border-radius or modal elevation.
    expect(value('.mtrl-side-sheet--modal.mtrl-side-sheet--end .mtrl-side-sheet__container', 'border-radius')).toBeUndefined();
    expect(value('.mtrl-side-sheet--modal.mtrl-side-sheet--start .mtrl-side-sheet__container', 'border-radius')).toBeUndefined();
  });
});
