// test/styles/fab-menu.test.ts
//
// The FAB menu stylesheet against FabMenuBaselineTokens and the
// m3.material.io FAB menu specs: the close button, the list and its items,
// the three colour sets, and reduced motion (no stagger, no movement, a fade).
import { describe, test, expect, beforeAll } from 'bun:test';
import { compileString } from 'sass';
import { corner } from '../utils/corner';

let css = '';
let arms = '';

const rules = (selector: string, sheet: string = css): string[] => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return Array.from(sheet.matchAll(new RegExp(`(^|\\n)\\s*${escaped}\\s*\\{([^}]*)\\}`, 'g')), (m) => m[2]);
};

const value = (selector: string, property: string, sheet: string = css): string | undefined =>
  rules(selector, sheet)
    .map((block) => block.match(new RegExp(`(?:^|;|\\n)\\s*${property}\\s*:\\s*([^;]+);`))?.[1].trim())
    .filter((v): v is string => v !== undefined)
    .pop();

/** A property of the first rule for a selector: the base rule, before any media query. */
const base = (selector: string, property: string): string | undefined =>
  rules(selector)
    .map((block) => block.match(new RegExp(`(?:^|;|\\n)\\s*${property}\\s*:\\s*([^;]+);`))?.[1].trim())
    .find((v): v is string => v !== undefined);

/** A declaration of a direction arm's ancestor form: `:where(.mtrl-rtl) <selector>`. The arms exist only in the lowered form's sheet. */
const rtl = (selector: string, property: string, sheet: string = arms): string | undefined => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return Array.from(
    sheet.matchAll(new RegExp(`:where\\(\\.mtrl-rtl\\) ${escaped}(?![\\w-])[^{]*\\{([^}]*)\\}`, 'g')),
    (m) => m[1]!,
  )
    .map((block) => block.match(new RegExp(`(?:^|;|\\n)\\s*${property}\\s*:\\s*([^;]+);`))?.[1].trim())
    .find((v): v is string => v !== undefined);
};

/** A declaration of the root-carried marker form of a bottom-start inner part. */
const self = (selector: string, property: string): string | undefined => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return Array.from(
    arms.matchAll(new RegExp(`\\.mtrl-fab-menu--bottom-start:where\\(\\.mtrl-rtl, \\[dir=rtl\\]\\) ${escaped}(?![\\w-])[^{]*\\{([^}]*)\\}`, 'g')),
    (m) => m[1]!,
  )
    .map((block) => block.match(new RegExp(`(?:^|;|\\n)\\s*${property}\\s*:\\s*([^;]+);`))?.[1].trim())
    .find((v): v is string => v !== undefined);
};

const reduced = (): string => css.slice(css.indexOf('@media (prefers-reduced-motion: reduce)'));

beforeAll(() => {
  css = compileString(`@use 'components/fab-menu';`, { loadPaths: ['src/styles'], style: 'expanded' }).css.replace(/,\n\s*/g, ', ');
  arms = compileString(
    `@use 'abstract/emit' as config with ($direction-arms: true);\n@use 'components/fab-menu';`,
    { loadPaths: ['src/styles'], style: 'expanded' },
  ).css.replace(/,\n\s*/g, ', ');
});

describe('fab menu stylesheet', () => {
  test('the close button: 56dp, round, the colour set role', () => {
    const open = '.mtrl-fab-menu--list.mtrl-fab-menu--open .mtrl-fab-menu__fab';
    expect(value(open, 'width')).toBe('56px');
    expect(value(open, 'height')).toBe('56px');
    // Half the close button: the corner lerps to 28dp. Towards the
    // full-shape 9999px it went round at once and, on closing, the spring's
    // undershoot took it below 0, a square corner.
    expect(value(open, 'border-radius')).toBe('28px');
    expect(value(open, 'background-color')).toBe('var(--mtrl-fab-menu-close)');
    expect(value(open, 'color')).toBe('var(--mtrl-fab-menu-on-close)');
    expect(value('.mtrl-fab-menu__close', 'width')).toBe('20px');
  });

  test('the close button keeps the FAB\'s top trailing corner', () => {
    // Doubled with .mtrl-fab, whose position: relative a single class lost to:
    // a medium FAB shrank towards its start edge
    expect(value('.mtrl-fab.mtrl-fab-menu__fab', 'position')).toBe('absolute');
    expect(value('.mtrl-fab.mtrl-fab-menu__fab', 'inset-block-start')).toBe('0');
    // The adopted sheet keeps the logical trailing edge, which mirrors natively.
    expect(value('.mtrl-fab.mtrl-fab-menu__fab', 'inset-inline-end')).toBe('0');
    // The lowered artefact writes the physical side; the trailing edge is the
    // left one in RTL.
    expect(value('.mtrl-fab.mtrl-fab-menu__fab', 'right', arms)).toBe('0');
    expect(rtl('.mtrl-fab.mtrl-fab-menu__fab', 'left')).toBe('0');
    expect(rtl('.mtrl-fab.mtrl-fab-menu__fab', 'right')).toBe('auto');
    expect(value('.mtrl-fab-menu--medium', 'width')).toBe('80px');
    expect(value('.mtrl-fab-menu--large', 'height')).toBe('96px');
  });

  test('bottom-start anchors the FAB, the list and the items to the inline start', () => {
    const fab = '.mtrl-fab-menu--bottom-start .mtrl-fab.mtrl-fab-menu__fab';
    const list = '.mtrl-fab-menu--bottom-start .mtrl-fab-menu__list';
    const item = '.mtrl-fab-menu--bottom-start .mtrl-fab-menu__item';
    expect(value(fab, 'inset-inline-start')).toBe('0');
    expect(value(fab, 'inset-inline-end')).toBe('auto');
    expect(value(list, 'inset-inline-start')).toBe('0');
    expect(value(list, 'inset-inline-end')).toBe('auto');
    expect(value(list, 'align-items')).toBe('flex-start');
    expect(value(item, 'justify-content')).toBe('flex-start');
    expect(value('.mtrl-fab-menu--bottom-end', 'inset-inline-end')).toBe('var(--mtrl-fab-menu-margin)');
    expect(value('.mtrl-fab-menu--bottom-end', 'inset-inline-start')).toBeUndefined();
    // The lowered artefacts write the physical start side and mirror it under
    // the arm; the physical rules alone do not mirror.
    expect(value(fab, 'left', arms)).toBe('0');
    expect(value(fab, 'right', arms)).toBe('auto');
    expect(rtl(fab, 'right')).toBe('0');
    expect(rtl(fab, 'left')).toBe('auto');
    expect(rtl(list, 'right')).toBe('0');
    expect(rtl(list, 'left')).toBe('auto');
    expect(value('.mtrl-fab-menu--bottom-end', 'right', arms)).toBe('var(--mtrl-fab-menu-margin)');
    expect(rtl('.mtrl-fab-menu--bottom-end', 'left')).toBe('var(--mtrl-fab-menu-margin)');
    expect(rtl('.mtrl-fab-menu--bottom-end', 'right')).toBe('auto');
    // The menu root itself can carry the marker: the runtime writes mtrl-rtl
    // there and dir="rtl" may sit on it, while the arms above need an ancestor.
    expect(self('.mtrl-fab.mtrl-fab-menu__fab', 'right')).toBe('0');
    expect(self('.mtrl-fab.mtrl-fab-menu__fab', 'left')).toBe('auto');
    expect(self('.mtrl-fab-menu__list', 'right')).toBe('0');
    expect(self('.mtrl-fab-menu__list', 'left')).toBe('auto');
  });

  test('the list: 8dp above the close button, items 4dp apart, end-aligned', () => {
    expect(value('.mtrl-fab-menu__list', 'bottom')).toBe('calc(100% + 8px)');
    expect(value('.mtrl-fab-menu__list', 'gap')).toBe('4px');
    expect(value('.mtrl-fab-menu__list', 'align-items')).toBe('flex-end');
    expect(value('.mtrl-fab-menu__list', 'overflow-y')).toBeUndefined();
    expect(value('.mtrl-fab-menu--list-scroll .mtrl-fab-menu__list', 'overflow-y')).toBe('auto');
    expect(value('.mtrl-fab-menu__list', 'inset-inline-end')).toBe('0');
    expect(value('.mtrl-fab-menu__list', 'right', arms)).toBe('0');
    expect(rtl('.mtrl-fab-menu__list', 'left')).toBe('0');
    expect(rtl('.mtrl-fab-menu__list', 'right')).toBe('auto');
  });

  test('the scrolling list: shadow room with matching negative margins, end room to the clip edge, and the FAB above the list', () => {
    const scroll = '.mtrl-fab-menu--list-scroll .mtrl-fab-menu__list';
    expect(value(scroll, 'box-sizing')).toBe('content-box');
    expect(value(scroll, 'overflow-y')).toBe('auto');
    expect(value(scroll, 'padding')).toBe('8px 16px var(--mtrl-fab-menu-scroll-end)');
    expect(value(scroll, 'margin')).toBe('-8px -16px calc(-1 * var(--mtrl-fab-menu-scroll-end))');
    expect(value(scroll, 'scroll-padding-block')).toBe('8px var(--mtrl-fab-menu-scroll-end)');
    expect(value(scroll, 'pointer-events')).toBeUndefined();
    expect(value('.mtrl-fab-menu--list-scroll .mtrl-fab-menu__fab', 'z-index')).toBe('1');
    // The fit list is unchanged: no room, no stacking change.
    expect(value('.mtrl-fab-menu__list', 'padding')).toBeUndefined();
    expect(value('.mtrl-fab-menu__fab', 'z-index')).toBeUndefined();
  });

  test('an item: a 56dp pill, 24dp at each end, 24dp icon 8dp from a title-medium label', () => {
    const item = '.mtrl-fab-menu__item';
    const content = '.mtrl-fab-menu__item-content';
    expect(value(item, 'height')).toBe('56px');
    expect(value(content, 'min-width')).toBe('56px');
    expect(value(content, 'padding')).toBe('0 24px');
    expect(value(content, 'gap')).toBe('8px');
    expect(value(item, 'border-radius')).toBe(corner(9999));
    expect(value(item, 'font-size')).toBe('16px');
    expect(value(item, 'font-weight')).toBe('500');
    expect(value('.mtrl-fab-menu__item-icon', 'width')).toBe('24px');
    expect(value(item, 'box-shadow')).toBeUndefined();
  });

  test('the colour sets: the close button on the role, the items on its container', () => {
    for (const role of ['primary', 'secondary', 'tertiary']) {
      const set = `.mtrl-fab-menu--${role}`;
      expect(value(set, '--mtrl-fab-menu-close')).toBe(`var(--mtrl-sys-color-${role})`);
      expect(value(set, '--mtrl-fab-menu-on-close')).toBe(`var(--mtrl-sys-color-on-${role})`);
      expect(value(set, '--mtrl-fab-menu-item')).toBe(`var(--mtrl-sys-color-${role}-container)`);
      expect(value(set, '--mtrl-fab-menu-on-item')).toBe(`var(--mtrl-sys-color-on-${role}-container)`);
    }
  });

  test('items reveal their width on FastSpatial and fade on FastEffects, after their delay', () => {
    const transition = base('.mtrl-fab-menu__item', 'transition') ?? '';
    expect(transition).toContain('opacity 175ms');
    expect(transition).toContain('width 425ms');
    expect(value('.mtrl-fab-menu__item', 'transition-delay')).toBe('var(--mtrl-fab-menu-delay, 0ms)');
    // A pill at every width, its content end-anchored and clipped at the start
    expect(value('.mtrl-fab-menu__item', 'width')).toBe('0');
    expect(value('.mtrl-fab-menu__item', 'overflow')).toBe('hidden');
    expect(value('.mtrl-fab-menu__item', 'justify-content')).toBe('flex-end');
    expect(value('.mtrl-fab-menu__item-content', 'flex-shrink')).toBe('0');
    expect(value('.mtrl-fab-menu--open .mtrl-fab-menu__item', 'width')).toBe('var(--mtrl-fab-menu-item-width, auto)');
    expect(css).not.toContain('clip-path');
  });

  test('reduced motion: no stagger, no movement, a fade only', () => {
    const block = reduced();
    // The shorthand resets the delay: no stagger
    expect(block).toMatch(/\.mtrl-fab-menu__item\s*\{[^}]*transition: opacity 175ms[^;]*;/);
    expect(block).not.toMatch(/\.mtrl-fab-menu__item[^{]*\{[^}]*transition-delay/);
    expect(block).toMatch(/\.mtrl-fab\.mtrl-fab-menu__fab\s*\{[^}]*transition: background-color 175ms[^;]*, color 175ms[^;]*;/);
  });

  test('colours move on the clamped spring: never past their target', () => {
    const transition = base('.mtrl-fab.mtrl-fab-menu__fab', 'transition') ?? '';
    const easing = (property: string) => transition.split(/,\s*(?=[a-z-]+ \d)/).find((part) => part.startsWith(`${property} `)) ?? '';
    for (const property of ['background-color', 'color']) {
      const points = [...easing(property).matchAll(/linear\(([^)]*)\)/g)][0]?.[1].split(',').map(Number) ?? [];
      expect(points.length).toBe(25);
      expect(Math.max(...points)).toBeLessThanOrEqual(1);
    }
    // Size and corner keep the spring's overshoot, as Compose's Dp lerp does
    const width = [...easing('width').matchAll(/linear\(([^)]*)\)/g)][0]?.[1].split(',').map(Number) ?? [];
    expect(Math.max(...width)).toBeCloseTo(1.094, 3);
  });

  test('the menu presentation shows no list', () => {
    expect(value('.mtrl-fab-menu--menu .mtrl-fab-menu__list', 'display')).toBe('none');
  });

  test('list-item hover paints Level4 and focus/press paint Level3 (#1288)', () => {
    const ref = compileString(
      `@use 'abstract/mixins' as m;
       .l3 { @include m.elevation(3); }
       .l4 { @include m.elevation(4); }`,
      { loadPaths: ['src/styles'], style: 'expanded' },
    ).css;
    expect(value('.mtrl-fab-menu button.mtrl-fab-menu__item:hover', 'box-shadow'))
      .toBe(value('.l4', 'box-shadow', ref));
    expect(value('.mtrl-fab-menu button.mtrl-fab-menu__item:focus-visible, .mtrl-fab-menu button.mtrl-fab-menu__item:active', 'box-shadow'))
      .toBe(value('.l3', 'box-shadow', ref));
  });
});
