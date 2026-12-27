// test/styles/button-group.test.ts
//
// Pins the compiled button group stylesheet to the Material 3 button group
// specs (m3.material.io, Compose ButtonGroupDefaults).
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
  css = compileString(`@use 'components/button-group';`, {
    loadPaths: ['src/styles'],
    style: 'expanded',
  }).css.replace(/,\n/g, ', ');
});

describe('button group stylesheet', () => {
  test('the group is a flex row spaced by the size gap; buttons follow the container height', () => {
    expect(value('.mtrl-button-group', 'gap')).toBe('var(--mtrl-button-group-gap, 12px)');
    // The height the group sets is the size's base; the scale's property
    // lowers it 4dp a step, and the height-scale is what the buttons read
    expect(value('.mtrl-button-group', '--mtrl-button-group-height-scale'))
      .toBe('max(32px, var(--mtrl-button-group-height) + 4px * var(--mtrl-density, 0))');
    expect(value('.mtrl-button-group--size-s', '--mtrl-button-group-height-scale'))
      .toBe('max(28px, var(--mtrl-button-group-height) + 4px * var(--mtrl-density, 0))');
    expect(value('.mtrl-button-group', '--mtrl-button-group-pressed-corner'))
      .toBe('var(--mtrl-sys-shape-corner-extra-small, 4px)');
    expect(value('.mtrl-button-group--size-l', '--mtrl-button-group-pressed-corner'))
      .toBe('var(--mtrl-sys-shape-corner-medium, 12px)');
    expect(value('.mtrl-button-group--size-xl', '--mtrl-button-group-pressed-corner'))
      .toBe('var(--mtrl-sys-shape-corner-large, 16px)');
    expect(value('.mtrl-button-group > .mtrl-button, .mtrl-button-group > .mtrl-icon-button', 'height')).toBe('var(--mtrl-button-group-height-scale)');
  });

  test('buttons keep their own colours: the group paints no containers, borders or dividers', () => {
    expect(css).not.toMatch(/background-color:/);
    expect(css).not.toMatch(/border(-right|-bottom|-color)?:/);
    expect(css).not.toMatch(/box-shadow:/);
    expect(css).not.toContain('opacity: 0.38');
  });

  test('connected: square inner corners, round outer corners, the pressed corner of the size, pill when selected', () => {
    const all = '.mtrl-button-group--connected > .mtrl-button, .mtrl-button-group--connected > .mtrl-icon-button';
    expect(value(all, '--mtrl-button-shape')).toBe('var(--mtrl-button-group-inner-corner)');
    expect(value(all, '--mtrl-button-shape-pressed')).toBe('var(--mtrl-button-group-pressed-corner)');
    expect(value(all, '--mtrl-button-shape-selected')).toBe('var(--mtrl-button-group-radius)');
    expect(value('.mtrl-button-group--connected > .mtrl-button-group__button--first', '--mtrl-button-shape'))
      .toBe('var(--mtrl-button-group-rest-outer-corner) var(--mtrl-button-group-inner-corner) var(--mtrl-button-group-inner-corner) var(--mtrl-button-group-rest-outer-corner)');
    expect(value('.mtrl-button-group--connected > .mtrl-button-group__button--last', '--mtrl-button-shape-pressed'))
      .toBe('var(--mtrl-button-group-pressed-corner) var(--mtrl-button-group-radius) var(--mtrl-button-group-radius) var(--mtrl-button-group-pressed-corner)');
    expect(value('.mtrl-button-group--connected.mtrl-button-group--vertical > .mtrl-button-group__button--first', '--mtrl-button-shape'))
      .toBe('var(--mtrl-button-group-rest-outer-corner) var(--mtrl-button-group-rest-outer-corner) var(--mtrl-button-group-inner-corner) var(--mtrl-button-group-inner-corner)');
  });

  test('square connected groups keep the XS outer corner at 4dp', () => {
    const group = '.mtrl-button-group--connected.mtrl-button-group--square';
    const outer = '--mtrl-button-group-rest-outer-corner';
    expect(value('.mtrl-button-group--connected', outer)).toBe('var(--mtrl-button-group-radius)');
    expect(value(group, outer)).toBe('var(--mtrl-button-group-inner-corner)');
    expect(value(`${group}.mtrl-button-group--size-xs`, outer)).toBe('var(--mtrl-sys-shape-corner-extra-small, 4px)');
  });

  test('xs and s connected groups keep the item minimum width on its density token', () => {
    const sel = '.mtrl-button-group--connected.mtrl-button-group--size-xs > .mtrl-button, .mtrl-button-group--connected.mtrl-button-group--size-xs > .mtrl-icon-button, .mtrl-button-group--connected.mtrl-button-group--size-s > .mtrl-button, .mtrl-button-group--connected.mtrl-button-group--size-s > .mtrl-icon-button';
    // 48px at every density: the hit area only extends vertically, so the
    // item's width is its target width (#820).
    expect(value('.mtrl-button-group', '--mtrl-button-group-item-min-width'))
      .toBe('max(48px, 48px + 4px * var(--mtrl-density, 0))');
    expect(value(sel, 'min-width')).toBe('var(--mtrl-button-group-item-min-width)');
  });

  test('the xs group density and item padding tokens step with the height', () => {
    expect(value('.mtrl-button-group--size-xs', '--mtrl-button-group-height-scale'))
      .toBe('max(24px, var(--mtrl-button-group-height) + 4px * var(--mtrl-density, 0))');
    expect(value('.mtrl-button-group--size-xs', '--mtrl-button-group-item-padding'))
      .toBe('max(4px, 12px + 4px * var(--mtrl-density, 0))');
    expect(value('.mtrl-button-group > .mtrl-button', 'padding-inline'))
      .toBe('var(--mtrl-button-group-item-padding)');
  });

  test('standard groups leave the shape to the buttons', () => {
    expect(rules('.mtrl-button-group--standard > .mtrl-button')).toHaveLength(0);
    expect(css).not.toContain('.mtrl-button-group--standard');
  });

  test('labels shown on the selected button only', () => {
    expect(value('.mtrl-button-group--labels-selected > .mtrl-button', 'gap')).toBe('0');
    expect(value('.mtrl-button-group--labels-selected > .mtrl-button .mtrl-button__text', 'grid-template-columns')).toBe('minmax(0, 0fr)');
    expect(value('.mtrl-button-group--labels-selected > .mtrl-button-group__button--selected', 'gap')).toBe('8px');
    expect(value('.mtrl-button-group--labels-selected > .mtrl-button-group__button--selected .mtrl-button__text', 'grid-template-columns')).toBe('minmax(0, 1fr)');
  });

  test('size and shape changes ride the fast spatial spring, colours the effects spring', () => {
    const transition = value('.mtrl-button-group > .mtrl-button, .mtrl-button-group > .mtrl-icon-button', 'transition') ?? '';
    expect(transition).toMatch(/width var\(--mtrl-button-group-resize-duration, 425ms\) linear\(0(\.0)?, 0\.102, .*1\.094.*\)/);
    expect(value('.mtrl-button-group--pressing', '--mtrl-button-group-resize-duration')).toBe('0ms');
    expect(value('.mtrl-button-group', '--mtrl-button-group-resize-duration')).toBeUndefined();
    expect(transition).toMatch(/border-radius 425ms linear\(/);
    expect(transition).toMatch(/background-color 250ms linear\(0(\.0)?, /);
    expect(transition).not.toContain('cubic-bezier');
  });

  test('a collapsing label clips instead of showing an ellipsis', () => {
    expect(value('.mtrl-button-group--labels-selected > .mtrl-button .mtrl-button__text', 'text-overflow')).toBe('clip');
  });
});

describe('intrinsic label motion', () => {
  const compile = (source: string) => compileString(source, { loadPaths: ['src/styles'] }).css;
  const blocks = '@use "abstract/motion-blocks" as motion;';

  test('the helpers emit no rules and each returns one transition', () => {
    expect(compile(blocks)).toBe('');
    const probe = compile(`${blocks}
      .probe { transition: motion.grow(inline, 200ms ease), motion.fade(90ms linear); }
    `);
    expect(probe).toContain('transition: grid-template-columns 200ms ease, opacity 90ms linear;');
    expect(() => compile(`${blocks} .probe { transition: motion.grow(width, 200ms ease); }`)).toThrow(/axis/);
    expect(() => compile(`${blocks} .probe { transition: motion.fade(90ms); }`)).toThrow(/duration and easing/);
  });

  test('the selected label keeps its two timings with literals or scoped spring tokens', () => {
    const label = '.mtrl-button-group--labels-selected > .mtrl-button .mtrl-button__text';
    expect(value(label, 'transition')).toMatch(/^grid-template-columns 425ms linear\(.+\), opacity 250ms linear\(.+\)$/);
    const scoped = compile(`@use "config" with ($prefix: "demo", $spring-tokens: true);
      @use "components/button-group";`);
    const rule = scoped.split(label.replaceAll('mtrl-', 'demo-') + ' {')[1]?.split('}')[0];
    expect(rule).toContain('grid-template-columns var(--demo-sys-motion-spring-fast-spatial-duration, 425ms) var(--demo-sys-motion-spring-fast-spatial-easing, linear(');
    expect(rule).toContain('opacity var(--demo-sys-motion-spring-default-effects-duration, 250ms) var(--demo-sys-motion-spring-default-effects-easing, linear(');
  });
});
