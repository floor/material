// test/styles/toolbar-tokens.test.ts
//
// Regression checks for M3 toolbar tokens (#1273, #1274, #1275, #1277):
// - floating container elevation Level3; paired default FAB Level1, medium FAB Level2
// - resting action button container uses the bar's surface role
// - standard unselected text button label uses on-surface-variant
// - standard selected toggle button uses secondary-container / on-secondary-container
import { beforeAll, describe, expect, test } from 'bun:test';
import { compileString } from 'sass';

const compile = (source: string): string =>
  compileString(`@use 'components/${source}';`, { loadPaths: ['src/styles'], style: 'expanded' }).css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/,\n/g, ', ');

const value = (css: string, selector: string, property: string): string | undefined => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return Array.from(css.matchAll(new RegExp(`(^|\\n)${escaped}\\s*\\{([^}]*)\\}`, 'g')))
    .flatMap(([, , block]) => Array.from(block.matchAll(/([\w-]+)\s*:\s*([^;]+);/g)))
    .filter(([, name]) => name === property)
    .map(([, , result]) => result.trim())
    .pop();
};

let toolbar = '';
let elevationRef = '';

beforeAll(() => {
  toolbar = compile('toolbar');
  elevationRef = compileString(
    `@use 'abstract/mixins' as m;
     .l1 { @include m.elevation(1); }
     .l2 { @include m.elevation(2); }
     .l3 { @include m.elevation(3); }`,
    { loadPaths: ['src/styles'], style: 'expanded' },
  ).css;
});

describe('toolbar M3 token rules (#1273-#1277)', () => {
  test('#1273: floating elevated bar is Level3 and paired FABs are Level1 (default) / Level2 (medium)', () => {
    expect(value(toolbar, '.mtrl-toolbar--elevated .mtrl-toolbar__bar', 'box-shadow'))
      .toBe(value(elevationRef, '.l3', 'box-shadow'));
    expect(value(toolbar, '.mtrl-toolbar--floating .mtrl-toolbar__fab > .mtrl-fab', 'box-shadow'))
      .toBe(value(elevationRef, '.l1', 'box-shadow'));
    expect(value(toolbar, '.mtrl-toolbar--floating .mtrl-toolbar__fab > .mtrl-fab.mtrl-fab--medium', 'box-shadow'))
      .toBe(value(elevationRef, '.l2', 'box-shadow'));
  });

  test('#1274: resting unselected standard icon button paints the bar container surface', () => {
    expect(
      value(
        toolbar,
        '.mtrl-toolbar__bar > .mtrl-icon-button--standard:not(.mtrl-icon-button--selected):not(:disabled)',
        'background-color',
      ),
    ).toBe('var(--mtrl-toolbar-container)');
  });

  test('#1275: standard toolbar sets unselected text button label colour to on-surface-variant', () => {
    expect(value(toolbar, '.mtrl-toolbar', '--mtrl-button-text-color'))
      .toBe('var(--mtrl-sys-color-on-surface-variant)');
    expect(value(toolbar, '.mtrl-toolbar--vibrant', '--mtrl-button-text-color'))
      .toBe('var(--mtrl-sys-color-on-primary-container)');
  });

  test('#1277: standard toolbar sets selected toggle roles to secondary-container / on-secondary-container', () => {
    expect(value(toolbar, '.mtrl-toolbar', '--mtrl-icon-button-selected-container'))
      .toBe('var(--mtrl-sys-color-secondary-container)');
    expect(value(toolbar, '.mtrl-toolbar', '--mtrl-icon-button-selected-color'))
      .toBe('var(--mtrl-sys-color-on-secondary-container)');
    expect(value(toolbar, '.mtrl-toolbar', '--mtrl-toolbar-item-selected-tonal-container'))
      .toBe('var(--mtrl-sys-color-secondary-container)');
    expect(value(toolbar, '.mtrl-toolbar', '--mtrl-toolbar-item-selected-tonal-color'))
      .toBe('var(--mtrl-sys-color-on-secondary-container)');
  });
});
