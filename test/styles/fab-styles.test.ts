import { beforeAll, describe, expect, test } from 'bun:test';
import { compileString } from 'sass';
import { corner } from '../utils/corner';
import { createBaseConfig as fabConfig } from '../../src/components/fab/config';
import { createBaseConfig as extendedConfig } from '../../src/components/extended-fab/config';
import { FAB_VARIANTS } from '../../src/components/fab/constants';
import { EXTENDED_FAB_VARIANTS } from '../../src/components/extended-fab/constants';

// FabPrimaryContainerTokens.kt, FabSecondaryContainerTokens.kt,
// ExtendedFabPrimaryTokens.kt; expressive colour names from the M3 specs.
let css: string;
const value = (selector: string, property: string) =>
  Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
    .filter(([, selectors]) => selectors.split(',').some(s => s.trim() === selector))
    .flatMap(([, , declarations]) => Array.from(declarations.matchAll(/([\w-]+):\s*([^;]+);/g)))
    .filter(([, name]) => name === property)
    .map(([, , result]) => result.trim()).pop();
const colour = (role: string) => `var(--mtrl-sys-color-${role})`;
const fabShadow = (level: number) => `var(--mtrl-fab-shadow, ${value(`.elevation-${level}`, 'box-shadow')})`;
const fabHoverShadow = (level: number) => `var(--mtrl-fab-shadow-hover, ${fabShadow(level)})`;
const alpha = (opacity: number) => `color-mix(in srgb, ${colour('on-surface')} ${opacity}%, transparent)`;
const variants = ['primary-container', 'secondary-container', 'tertiary-container', 'primary', 'secondary', 'tertiary', 'surface'];
const expressive = ['primary-container', 'secondary-container', 'tertiary-container', 'primary', 'secondary', 'tertiary'];

beforeAll(() => {
  css = compileString(`
    @use 'components/fab';
    @use 'components/extended-fab';
    @use 'abstract/mixins' as m;
    @for $level from 0 through 4 { .elevation-#{$level} { @include m.elevation($level); } }
  `, { loadPaths: ['src/styles'] }).css.replace(/\/\*[\s\S]*?\*\//g, '');
});

for (const component of ['fab', 'extended-fab']) {
  describe(`${component} expressive styles`, () => {
    const root = `.mtrl-${component}`;
    test('default configuration and base CSS use primary-container', () => {
      const config = component === 'fab' ? fabConfig : extendedConfig;
      const constants = component === 'fab' ? FAB_VARIANTS : EXTENDED_FAB_VARIANTS;
      expect(config({ ariaLabel: 'Compose' }).variant).toBe('primary-container');
      // Branded is exposed on the ordinary FAB (#1125) and the extended FAB (#1126).
      const expected = [...variants, 'branded'];
      expect(Object.values(constants) as string[]).toEqual(expected);
      expect(value(root, 'background-color')).toBe(colour('primary-container'));
      expect(value(root, 'color')).toBe(colour('on-primary-container'));
      expect(value(root, 'box-shadow')).toBe(fabShadow(3));
    });
    if (component === 'extended-fab') {
      test('branded palette: Surface Container High, on-surface label, primary states, 36px icon and LabelLarge', () => {
        // md.comp.extended-fab.branded.* (read 2026-12-06): Surface Container
        // High rest, Surface Container Low lowered, on-surface label at rest
        // and primary on interaction; 56px box, 36px icon, CornerLarge,
        // primary state layers and the base elevation ladder. The set has no
        // icon colour token, so the artwork keeps its own paint.
        expect(value(`${root}--branded`, 'background-color')).toBe(colour('surface-container-high'));
        expect(value(`${root}--branded`, 'color')).toBe(colour('on-surface'));
        expect(value(`${root}--branded${root}--lowered`, 'background-color')).toBe(colour('surface-container-low'));
        expect(value(`${root}--branded`, '--mtrl-extended-fab-height')).toBe('56px');
        expect(value(`${root}--branded`, '--mtrl-extended-fab-icon-size')).toBe('36px');
        expect(value(`${root}--branded`, '--mtrl-extended-fab-radius')).toBe(corner(16));
        for (const state of [':hover', ':focus-visible', ':active']) {
          expect(value(`${root}--branded${state}`, 'color')).toBe(colour('primary'));
        }
        const text = `${root}--branded ${root}__text`;
        expect(value(text, 'font-size')).toBe('14px');
        expect(value(text, 'line-height')).toBe('20px');
        expect(value(text, 'font-weight')).toBe('500');
        expect(value(text, 'letter-spacing')).toBe('0.1px');
      });
    }
    if (component === 'fab') {
      test('branded palette paints the container, never the icon colour', () => {
        // md.comp.fab.branded.* (read 2026-12-06): Surface Container High, the
        // 36px icon, primary state layers, Surface Container Low lowered, and
        // no icon colour token — the artwork keeps its own paint.
        expect(value(`${root}--branded`, 'background-color')).toBe(colour('surface-container-high'));
        expect(value(`${root}--branded`, 'color')).toBeUndefined();
        expect(value(`${root}--branded ${root}__icon`, 'width')).toBe('36px');
        expect(value(`${root}--branded ${root}__icon svg`, 'width')).toBe('36px');
        expect(value(`${root}--branded${root}--lowered`, 'background-color')).toBe(colour('surface-container-low'));
        for (const [state, opacity] of [[':hover', '0.08'], [':focus-visible', '0.1'], [':active', '0.1']] as const) {
          const layer = `${root}--branded${state}${state === ':active' ? ':not(:has(> .mtrl-ripple))' : ''}::before`;
          expect(value(layer, 'background-color')).toBe(colour('primary'));
          expect(value(layer, 'opacity')).toBe(opacity);
        }
        // The ripple is the pressed layer and paints primary, not currentColor.
        expect(value(`${root}--branded .mtrl-ripple-wave`, 'background-color')).toBe(colour('primary'));
      });
    }
    for (const variant of expressive) {
      test(`${variant} palette`, () => {
        expect(value(`${root}--${variant}`, 'background-color')).toBe(colour(variant));
        expect(value(`${root}--${variant}`, 'color')).toBe(colour(`on-${variant}`));
      });
    }
    test('surface palette: surface-container-high fill, primary foreground, lowered surface-container-low', () => {
      expect(value(`${root}--surface`, 'background-color')).toBe(colour('surface-container-high'));
      expect(value(`${root}--surface`, 'color')).toBe(colour('primary'));
      expect(value(`${root}--surface${root}--lowered`, 'background-color')).toBe(colour('surface-container-low'));
      expect(value(`${root}:hover::before`, 'background-color')).toBe('currentColor');
    });
    for (const [state, level, opacity] of [['hover', 4, '0.08'], ['focus-visible', 3, '0.1'], ['active', 3, '0.1']] as const) {
      test(`${state} elevation and currentColor layer`, () => {
        expect(value(`${root}:${state}`, 'box-shadow')).toBe(state === 'hover' ? fabHoverShadow(level) : fabShadow(level));
        // The pressed layer yields to the ripple.
        const layer = `${root}:${state}${state === 'active' ? ':not(:has(> .mtrl-ripple))' : ''}::before`;
        expect(value(layer, 'background-color')).toBe('currentColor');
        expect(value(layer, 'opacity')).toBe(opacity);
      });
    }
    test('lowered rest/hover/focus/pressed use 1/2/1/1 and do not translate', () => {
      for (const [state, level] of [['', 1], [':hover', 2], [':focus-visible', 1], [':active', 1]] as const) {
        const selector = `${root}${root}--lowered${state}`;
        expect(value(selector, 'box-shadow')).toBe(state === ':hover' ? fabHoverShadow(level) : fabShadow(level));
        expect(value(selector, 'transform')).toBeUndefined();
      }
      expect(css).not.toContain('translateY(1px)');
    });
    for (const disabled of [':disabled', `${root}--disabled`]) {
      test(`${disabled} uses the compatibility palette and zero elevation, including interactive states`, () => {
        const selector = `${root}${disabled}`;
        for (const state of ['', ':hover', ':focus-visible', ':active']) {
          expect(value(`${selector}${state}`, 'background-color')).toBe(alpha(12));
          expect(value(`${selector}${state}`, 'color')).toBe(alpha(38));
          expect(value(`${selector}${state}`, 'box-shadow')).toBe(value('.elevation-0', 'box-shadow'));
        }
        expect(value(`${selector}::before`, 'display')).toBe('none');
        expect(css.indexOf(selector)).toBeGreaterThan(css.indexOf(`${root}${root}--lowered:hover`));
      });
    }
  });
}
test('no fabricated dark roles, duplicate disabled scheme, or important overrides', () => {
  expect(css).not.toContain('on-surface-dim');
  expect(css).not.toContain('data-theme-mode');
  expect(css).not.toContain('!important');
});

// 3.20.0 restores the baseline Surface color style (#1154)
test('the surface style is exposed on both controls', () => {
  expect(css).toMatch(/\.mtrl-fab--surface\b/);
  expect(css).toMatch(/\.mtrl-extended-fab--surface\b/);
});
