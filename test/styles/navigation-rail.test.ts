// test/styles/navigation-rail.test.ts
//
// The expanded destination's height is the M3 item container height (64dp,
// "Nav rail item - Common") and Compose's
// NavigationRailBaselineItemTokens.ContainerHeight (64.0dp); the library
// drew it 56px.
import { expect, test } from 'bun:test';
import { compileString } from 'sass';

const css = compileString(`@use 'components/navigation-rail';`, { loadPaths: ['src/styles'], style: 'expanded' }).css;

/** The declarations of every rule whose selector is exactly this */
const rules = (selector: string): string[] =>
  Array.from(css.matchAll(/(?:^|\n)([^{}\n]+)\{([^}]*)\}/g))
    .filter((m) => m[1]!.split(',').map((part) => part.trim()).includes(selector))
    .map((m) => m[2]!);

test('the expanded destination is 64px tall', () => {
  const expanded = rules('.mtrl-navigation-rail--expanded .mtrl-navigation-rail__item');
  expect(expanded.length).toBeGreaterThan(0);
  for (const body of expanded) expect(body).toContain('block-size: 64px');
});

test('the collapsed destination keeps its 64px base height', () => {
  const items = rules('.mtrl-navigation-rail__item');
  expect(items.length).toBeGreaterThan(0);
  expect(items.join('')).toContain('block-size: 64px');
});
