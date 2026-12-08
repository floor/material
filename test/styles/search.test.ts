// test/styles/search.test.ts
//
// The docked search surface's height bounds include the 56 px header (and, in
// the contained variant, the 2 px gap): the M3 focused search measurements
// give a 240dp minimum and a maximum of two-thirds of the viewport (400dp at a
// 600 px viewport), and Compose applies DockedExpandedTableMinHeight 240dp and
// DockedExpandedTableMaxHeightScreenRatio to the layout that contains the
// field and the results. The library bounded the results alone.
import { expect, test } from 'bun:test';
import { compileString } from 'sass';

const css = compileString(`@use 'components/search';`, { loadPaths: ['src/styles'], style: 'expanded' }).css;

/** The declarations of every rule whose selector is exactly this */
const rules = (selector: string): string[] =>
  Array.from(css.matchAll(/(?:^|\n)([^{}\n]+)\{([^}]*)\}/g))
    .filter((m) => m[1]!.split(',').map((part) => part.trim()).includes(selector))
    .map((m) => m[2]!);

const content = '.mtrl-search--contained.mtrl-search--docked.mtrl-search--view .mtrl-search__content';

test('the contained docked bounds include the header and the gap', () => {
  const bodies = rules(content);
  expect(bodies.length).toBeGreaterThan(0);
  const joined = bodies.join('\n');
  // 240dp minimum - 56px header - 2px gap, or the two-thirds cap where the
  // window is short enough that the cap falls under the floor (900x300:
  // 182px against 142px); the cap wins, as Compose coerces it.
  expect(joined).toContain('min-height: min(182px, 66.6667vh - 58px)');
  // two-thirds of the viewport - 56px header - 2px gap
  expect(joined).toContain('calc(66.6667vh - 58px)');
});

test('the shared docked bounds are untouched by this fix', () => {
  // The divided variant keeps the shared rule: the results are bounded alone,
  // and a short window's cap wins over the floor as it does for Compose.
  const shared = rules('.mtrl-search--docked.mtrl-search--view .mtrl-search__content');
  const joined = shared.join('\n');
  expect(joined).toContain('min-height: min(240px, 66.67vh - 56px)');
  expect(joined).toContain('calc(66.67vh - 56px)');
});
