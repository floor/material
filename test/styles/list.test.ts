// test/styles/list.test.ts
//
// The list stylesheet's two variants. Standard is M3's baseline list: no
// container, square rows, and a selected row of 16px. Segmented is the expressive list
// (Compose ListItemDefaults.segmentedShapes, ListTokens.SegmentedGap): rows
// paint their own colour and shape, 2px apart.
import { describe, test, expect, beforeAll } from 'bun:test';
import { compileString } from 'sass';

let css = '';
let blocks: Array<{ selectors: string[]; body: string }> = [];

const SEG = '.mtrl-list--segmented > .mtrl-list__content';
const ITEM = '.mtrl-list__item';

const declared = (selector: string, property: string): string | undefined =>
  blocks
    .filter((block) => block.selectors.includes(selector))
    .map((block) => block.body.match(new RegExp(`(?:^|;|\\n)\\s*${property}\\s*:\\s*([^;]+);`))?.[1].trim())
    .filter((v): v is string => v !== undefined)
    .pop();

beforeAll(() => {
  css = compileString(`@use 'components/list';`, { loadPaths: ['src/styles'], style: 'expanded' }).css;
  blocks = Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g), (m) => ({
    selectors: m[1].split(',').map((s) => s.trim().replace(/\s+/g, ' ')),
    body: m[2],
  }));
});

/** The same sheet in the form the lowered artefacts ship (arms mode). */
const arms = (): string =>
  compileString(
    `@use 'abstract/emit' as config with ($direction-arms: true);\n@use 'components/list';`,
    { loadPaths: ['src/styles'], style: 'expanded' },
  ).css;

describe('list stylesheet: the container, both variants', () => {
  test('the list paints no background and has no radius', () => {
    expect(declared('.mtrl-list', 'background')).toBeUndefined();
    expect(declared('.mtrl-list', 'background-color')).toBeUndefined();
    expect(declared('.mtrl-list', 'border-radius')).toBeUndefined();
  });
});

describe('list stylesheet: standard', () => {
  test('an unselected row stays square; the selected row is 16px on every corner', () => {
    const large = 'var(--mtrl-sys-shape-corner-large, 16px)';
    const selected = '.mtrl-list:not(.mtrl-list--segmented) > .mtrl-list__content > .mtrl-list__item.mtrl-list__item--selected';
    expect(declared(selected, 'border-radius')).toBe(large);
    const rounding = blocks.filter((block) =>
      /border(-[a-z]+)*-radius\s*:/.test(block.body) &&
      block.selectors.some((selector) =>
        /\.mtrl-list__(item|action)/.test(selector) &&
        !selector.includes('.mtrl-list--segmented >') &&
        !/__(leading|trailing)/.test(selector)));
    const values = rounding.flatMap((block) => block.selectors.flatMap((selector) => {
      if (selector.includes('.mtrl-list--segmented >') || /__(leading|trailing)/.test(selector)) return [];
      if (!/\.mtrl-list__(item|action)/.test(selector)) return [];
      return Array.from(block.body.matchAll(/border(?:-[a-z]+)*-radius\s*:\s*([^;]+);/g), (m) => `${selector} ${m[1].trim()}`);
    }));
    expect(values.filter((value) => !value.endsWith(' inherit') && value !== `${selected} ${large}`)).toEqual([]);
  });
  test('a standard leading image and video are square; segmented keeps 8px', () => {
    const small = 'var(--mtrl-sys-shape-corner-small, 8px)';
    expect(declared('.mtrl-list__leading--image', 'border-radius')).toBe(small);
    expect(declared('.mtrl-list__leading--video', 'border-radius')).toBe(small);
    expect(declared('.mtrl-list:not(.mtrl-list--segmented) .mtrl-list__leading--image', 'border-radius')).toBe('0');
    expect(declared('.mtrl-list:not(.mtrl-list--segmented) .mtrl-list__leading--video', 'border-radius')).toBe('0');
  });
  test('an inset divider is 16px from both sides', () => {
    expect(declared('.mtrl-list__divider', 'margin-block')).toBe('0');
    expect(declared('.mtrl-list__divider--inset', 'margin-inline-start')).toBe('16px');
    expect(declared('.mtrl-list__divider--inset', 'margin-inline-end')).toBe('16px');
  });
  test('a row paints surface, or --mtrl-list-item-container-color', () => {
    expect(declared('.mtrl-list__item', 'background'))
      .toBe('var(--mtrl-list-item-container-color, var(--mtrl-sys-color-surface))');
  });
  test('no gap between rows', () => {
    expect(declared('.mtrl-list__content', 'gap')).toBeUndefined();
  });
});

describe('list stylesheet: segmented', () => {
  test('rows are 2px apart: --mtrl-list-segmented-gap', () => {
    expect(declared(SEG, 'gap')).toBe('var(--mtrl-list-segmented-gap, 2px)');
  });
  test('a row paints its own container colour: --mtrl-list-item-container-color', () => {
    expect(declared(`${SEG} > ${ITEM}:not(.mtrl-list__item--selected)`, 'background'))
      .toBe('var(--mtrl-list-item-container-color, var(--mtrl-sys-color-surface))');
    expect(declared('.mtrl-list__item--selected', 'background')).toBe('var(--mtrl-sys-color-secondary-container)');
  });
  test('every row has 10dp of its own top and bottom space; row-spacing lines keeps 8 and 12', () => {
    expect(declared('.mtrl-list--segmented > .mtrl-list__content > .mtrl-list__item', 'padding-block'))
      .toBe('max(0px, 10px + 2px * var(--mtrl-density, 0))');
    expect(declared('.mtrl-list--segmented.mtrl-list--row-spacing-lines > .mtrl-list__content > .mtrl-list__item', 'padding-block'))
      .toBe('max(0px, 8px + 2px * var(--mtrl-density, 0))');
    expect(declared('.mtrl-list--segmented.mtrl-list--row-spacing-lines > .mtrl-list__content > .mtrl-list__item--three-line', 'padding-block'))
      .toBe('max(0px, 12px + 2px * var(--mtrl-density, 0))');
  });
  test("tone surface-container keeps the earlier row colour", () => {
    expect(declared('.mtrl-list--segmented.mtrl-list--tone-surface-container > .mtrl-list__content > .mtrl-list__item:not(.mtrl-list__item--selected)', 'background'))
      .toBe('var(--mtrl-list-item-container-color, var(--mtrl-sys-color-surface-container))');
  });
  test('rest 4px, outer 16px, hovered 12px, focused, pressed and selected 16px', () => {
    const large = 'var(--mtrl-sys-shape-corner-large, 16px)';
    expect(declared(`${SEG} > ${ITEM}`, 'border-radius')).toBe('var(--mtrl-list-item-shape, var(--mtrl-sys-shape-corner-extra-small, 4px))');
    expect(declared(`${SEG} > ${ITEM}:first-child`, 'border-start-start-radius')).toBe(`var(--mtrl-list-item-shape-outer, ${large})`);
    expect(declared(`${SEG} > ${ITEM}:first-child`, 'border-start-end-radius')).toBe(`var(--mtrl-list-item-shape-outer, ${large})`);
    expect(declared(`${SEG} > ${ITEM}:last-child`, 'border-end-start-radius')).toBe(`var(--mtrl-list-item-shape-outer, ${large})`);
    expect(declared(`${SEG} > ${ITEM}:last-child`, 'border-end-end-radius')).toBe(`var(--mtrl-list-item-shape-outer, ${large})`);
    expect(declared(`${SEG} > ${ITEM}:hover:not(.mtrl-list__item--disabled):not(.mtrl-list__item--selected)`, 'border-radius'))
      .toBe('var(--mtrl-list-item-shape-hover, var(--mtrl-sys-shape-corner-medium, 12px))');
    expect(declared(`${SEG} > ${ITEM}:active:not(.mtrl-list__item--disabled):not(.mtrl-list__item--selected)`, 'border-radius'))
      .toBe(`var(--mtrl-list-item-shape-active, ${large})`);
    expect(declared(`${SEG} > ${ITEM}:has(.mtrl-list__action:focus-visible):not(.mtrl-list__item--disabled):not(.mtrl-list__item--selected)`, 'border-radius'))
      .toBe(`var(--mtrl-list-item-shape-active, ${large})`);
    expect(declared(`${SEG} > ${ITEM}.mtrl-list__item--selected`, 'border-radius')).toBe(`var(--mtrl-list-item-shape-active, ${large})`);
  });
  test('a divider or a subheader ends a group: the rows beside it take their outer corners', () => {
    expect(declared(`${SEG} > :not(${ITEM}) + ${ITEM}`, 'border-start-start-radius')).toBeDefined();
    expect(declared(`${SEG} > ${ITEM}:has(+ :not(${ITEM}))`, 'border-end-end-radius')).toBeDefined();
  });
  test('the six custom properties are read with fallbacks and declared nowhere', () => {
    for (const name of ['item-shape', 'item-shape-outer', 'item-shape-hover', 'item-shape-active', 'segmented-gap', 'item-container-color']) {
      expect([name, css.includes(`var(--mtrl-list-${name},`)]).toEqual([name, true]);
      expect([name, new RegExp(`--mtrl-list-${name}\\s*:`).test(css)]).toEqual([name, false]);
    }
  });

  test('a segmented group outer corners sit on the physical block edge in every artefact', () => {
    // A block-edge pair (the first row's top two corners, the last row's
    // bottom two): it mirrors to itself, so the lowered artefacts carry the
    // physical pair with no direction arm, while the adopted sheets keep the
    // logical pair (abstract/_direction.scss, scripts/build-styles.ts).
    const radius = 'var(--mtrl-list-item-shape-outer, var(--mtrl-sys-shape-corner-large, 16px))';
    expect(css).toContain(`border-start-start-radius: ${radius};`);
    expect(arms()).toContain(`border-top-left-radius: ${radius};`);
    expect(arms()).toContain(`border-bottom-right-radius: ${radius};`);
    // No logical corner property is left for a bundler to lower into :lang().
    expect(arms()).not.toMatch(/border-(start|end)-(start|end)-radius/);
  });
});

describe('listbox option radio', () => {
  test('the visual-only radio is a 20px circle that fills in when its option is selected', () => {
    expect(declared('.mtrl-list__radio', 'width')).toBe('20px');
    expect(declared('.mtrl-list__radio', 'border-radius')).toBe('50%');
    expect(declared('.mtrl-list__radio::after', 'border-radius')).toBe('50%');
    expect(declared('.mtrl-list__item--selected > .mtrl-list__radio::after', 'transform')).toContain('scale(1)');
    expect(declared('.mtrl-list__item[role=option]', 'cursor')).toBe('pointer');
  });
});
