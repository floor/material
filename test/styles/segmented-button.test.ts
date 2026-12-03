// test/styles/segmented-button.test.ts
//
// The segmented button stylesheet against the Material 3 outlined segmented
// button (OutlinedSegmentedButtonTokens, SegmentedButtonDefaults). Segments are
// buttons, so the segment shape is handed to the button through its own hooks
// rather than declared over the top of it.
import { describe, test, expect, beforeAll } from 'bun:test';
import { compileString } from 'sass';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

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
  css = compileString(`@use 'components/segmented-button';`, { loadPaths: ['src/styles'], style: 'expanded' }).css.replace(/,\n/g, ', ');
});

const group = '.mtrl-segmented-button';
const segment = '.mtrl-segmented-button .mtrl-button.mtrl-segmented-button__segment';
const round = 'var(--mtrl-segmented-button-radius)';

describe('segmented button stylesheet', () => {
  test('it wins on specificity, never on !important', () => {
    expect(css).not.toContain('!important');
  });

  test('40dp high, and density lowers the height only, 4dp a step to 28dp at -3', () => {
    expect(value(group, '--mtrl-segmented-button-height')).toBe('40px');
    expect(value(group, '--mtrl-segmented-button-height-scale')).toBe('max(28px, var(--mtrl-segmented-button-height) + 4px * var(--mtrl-density, 0))');
    expect(value(segment, 'height')).toBe('var(--mtrl-segmented-button-height-scale)');
    // the padding, the gap and the icon do not move with density
    expect(value(segment, 'padding')).toBe('0 12px');
    expect(value(segment, 'gap')).toBe('8px');
    expect(value(group, '--mtrl-segmented-button-icon-size')).toBe('18px');
  });

  test('segments share equal columns as wide as the widest', () => {
    expect(value(group, 'display')).toBe('inline-grid');
    expect(value(group, 'grid-auto-flow')).toBe('column');
    expect(value(group, 'grid-auto-columns')).toBe('1fr');
  });

  test('each segment has a 1dp outline, and neighbours overlap into one line', () => {
    expect(value(group, '--mtrl-segmented-button-outline-width')).toBe('1px');
    expect(value(segment, 'border')).toBe('var(--mtrl-segmented-button-outline-width) solid var(--mtrl-sys-color-outline)');
    expect(value(`${segment} + .mtrl-segmented-button__segment`, 'margin-inline-start')).toBe('calc(-1 * var(--mtrl-segmented-button-outline-width))');
  });

  test('segments are square, through the button shape hooks', () => {
    expect(value(segment, '--mtrl-button-shape')).toBe('0');
    expect(value(segment, '--mtrl-button-shape-pressed')).toBe('0');
    expect(value(segment, '--mtrl-button-shape-selected')).toBe('0');
    expect(value(segment, 'border-radius')).toBeUndefined();
  });

  test('only the outer ends round off, at half the scaled height, in every state', () => {
    expect(value(group, '--mtrl-segmented-button-radius')).toBe('calc(var(--mtrl-segmented-button-height-scale) / 2)');
    for (const hook of ['--mtrl-button-shape', '--mtrl-button-shape-pressed', '--mtrl-button-shape-selected']) {
      expect(value(`${segment}:first-child`, hook)).toBe(`${round} 0 0 ${round}`);
      expect(value(`${segment}:last-child`, hook)).toBe(`0 ${round} ${round} 0`);
      expect(value(`${segment}:only-child`, hook)).toBe(round);
    }
  });

  test('right to left mirrors the outer ends', () => {
    const rtl = (position: string) => `:where(.mtrl-rtl) ${segment}:not(:where(.mtrl-ltr, .mtrl-ltr *)):${position}`;
    const block = (position: string) => {
      const start = css.indexOf(`${rtl(position)}, `);
      expect(start).toBeGreaterThan(-1);
      return css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
    };
    expect(block('first-child')).toContain(`--mtrl-button-shape: 0 ${round} ${round} 0;`);
    expect(block('last-child')).toContain(`--mtrl-button-shape: ${round} 0 0 ${round};`);
  });

  test('colours: on-surface unselected, secondary-container selected', () => {
    expect(value(segment, 'background-color')).toBe('transparent');
    expect(value(segment, 'color')).toBe('var(--mtrl-sys-color-on-surface)');
    const selected = '.mtrl-segmented-button .mtrl-button.mtrl-segmented-button__segment--selected';
    expect(value(selected, 'color')).toBe('var(--mtrl-sys-color-on-secondary-container)');
    expect(value(`${selected}, ${selected}:disabled`, 'background-color')).toBe('var(--mtrl-sys-color-secondary-container)');
  });

  test('disabled: content on-surface 38%, outline on-surface 12%', () => {
    expect(value(`${segment}:disabled`, 'color')).toBe('color-mix(in srgb, var(--mtrl-sys-color-on-surface) 38%, transparent)');
    expect(value(`${segment}:disabled`, 'border-color')).toBe('color-mix(in srgb, var(--mtrl-sys-color-on-surface) 12%, transparent)');
  });

  test('the button keeps its own state layer and touch target', () => {
    // no ::before or ::after rule: the button's state layer and 48dp target stay
    expect(css).not.toMatch(/__segment[^{]*::(before|after)/);
  });

  test('the checkmark slot is always reserved and shows on a selected segment only', () => {
    // Selection never resizes the row: the slot keeps its width while hidden
    const mark = '.mtrl-segmented-button__checkmark';
    expect(value(mark, 'display')).toBe('inline-flex');
    expect(value(mark, 'visibility')).toBe('hidden');
    expect(value(mark, 'width')).toBe('var(--mtrl-segmented-button-icon-size)');
    const shown = '.mtrl-segmented-button .mtrl-segmented-button__segment--selected .mtrl-segmented-button__checkmark';
    expect(value(shown, 'visibility')).toBe('visible');
    expect(value(shown, 'animation')).toStartWith('mtrl-segmented-button-checkmark-in ');
    expect(css).toMatch(/@media \(prefers-reduced-motion: reduce\) \{\s*\.mtrl-segmented-button \.mtrl-segmented-button__segment--selected \.mtrl-segmented-button__checkmark \{\s*animation: none;/);
  });

  test('an unselected label sits centred, back by half the slot, and slides into place', () => {
    const half = 'calc((var(--mtrl-segmented-button-icon-size) + 8px) / 2)';
    const label = '.mtrl-segmented-button .mtrl-segmented-button__checkmark + .mtrl-button__text';
    expect(value(label, 'translate')).toBe(`calc(-1 * ${half}) 0`);
    expect(value(label, 'transition')).toStartWith('translate ');
    expect(value('.mtrl-segmented-button .mtrl-segmented-button__segment--selected .mtrl-segmented-button__checkmark + .mtrl-button__text', 'translate')).toBe('none');
    // right to left moves it the other way, and the selected rule still wins
    const rtl = css.indexOf(`[dir=rtl] ${label}:not(`);
    expect(rtl).toBeGreaterThan(-1);
    expect(css.slice(rtl, css.indexOf('}', rtl))).toContain(`translate: ${half} 0;`);
    expect(rtl).toBeLessThan(css.indexOf('.mtrl-segmented-button__segment--selected .mtrl-segmented-button__checkmark + .mtrl-button__text'));
  });
});

// The sheet is opt-in, outside the full stylesheet the shared prefix test
// compiles, so it proves its own custom properties follow the prefix.
for (const prefix of ['mtrl', 'custom']) {
  test(`its custom properties are built from the ${prefix} prefix, declared and read`, () => {
    const directory = mkdtempSync(join(tmpdir(), 'segmented-button-prefix-'));
    let compiled: string;
    try {
      const styles = join(directory, 'styles');
      cpSync('src/styles', styles, { recursive: true });
      const base = join(styles, 'abstract/_base.scss');
      writeFileSync(base, readFileSync(base, 'utf8').replace(/\$prefix:\s*'[^']+'/, `$prefix: '${prefix}'`));
      compiled = compileString("@use 'components/segmented-button';", { loadPaths: [styles] }).css;
    } finally { rmSync(directory, { recursive: true, force: true }); }
    const text = compiled.replace(/\/\*[\s\S]*?\*\//g, '');
    const names = [...new Set([
      ...Array.from(text.matchAll(/(?<![\w-])(--[\w-]+)\s*:/g), m => m[1]),
      ...Array.from(text.matchAll(/var\(\s*(--[\w-]+)/g), m => m[1]),
    ])];
    expect(names.filter(name => !name.startsWith(`--${prefix}-`))).toEqual([]);
    for (const name of ['segmented-button-height', 'segmented-button-radius', 'density', 'button-shape', 'sys-color-outline']) {
      expect(names).toContain(`--${prefix}-${name}`);
    }
    expect(compiled).toContain(`.${prefix}-segmented-button`);
  });
}
