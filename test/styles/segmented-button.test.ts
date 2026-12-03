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
const segment = '.mtrl-segmented-button .mtrl-segmented-button__segment';
const round = 'var(--mtrl-segmented-button-radius)';

describe('segmented button stylesheet', () => {
  test('it wins on specificity, never on !important', () => {
    expect(css).not.toContain('!important');
  });

  test('it styles only its own classes: no other component is overridden', () => {
    const classes = new Set(Array.from(css.matchAll(/\.(mtrl-[\w-]+)/g), m => m[1]));
    expect([...classes].filter(name => !name.startsWith('mtrl-segmented-button') && !['mtrl-rtl', 'mtrl-ltr', 'mtrl-ripple'].includes(name))).toEqual([]);
    // the ripple only as the child that marks a press
    expect(css.match(/\.mtrl-ripple[^)]/g)).toBeNull();
  });

  test('the base reset of a button is restated with the same values', () => {
    // The all-in-one sheet carries it unlayered, ahead of this layer: no
    // property it sets carries this component's look.
    expect(value(segment, 'background')).toBe('transparent');
    expect(value(segment, 'border')).toBe('none');
    expect(value(segment, 'padding')).toBe('0');
    expect(value(segment, 'font')).toBe('inherit');
    expect(value(segment, 'cursor')).toBe('pointer');
    for (const property of ['background-color', 'border-color', 'border-width', 'padding-inline', 'font-family', 'font-size']) {
      expect(css).not.toMatch(new RegExp(`\\.mtrl-segmented-button__segment(?:--selected)?(?::[\\w-]+)*\\s*\\{[^}]*\\b${property}\\s*:`));
    }
  });

  test('40dp high, and density lowers the height only, 4dp a step to 28dp at -3', () => {
    expect(value(group, '--mtrl-segmented-button-height')).toBe('40px');
    expect(value(group, '--mtrl-segmented-button-height-scale')).toBe('max(28px, var(--mtrl-segmented-button-height) + 4px * var(--mtrl-density, 0))');
    expect(value(segment, 'height')).toBe('var(--mtrl-segmented-button-height-scale)');
    expect(value(segment, 'min-width')).toBe('58px');
    // the padding inside the outline, the gap and the icon do not move with density
    expect(value('.mtrl-segmented-button__content', 'padding')).toBe('0 12px');
    expect(value('.mtrl-segmented-button__content', 'gap')).toBe('8px');
    expect(value(group, '--mtrl-segmented-button-icon-size')).toBe('18px');
    expect(value('.mtrl-segmented-button__icon', 'width')).toBe('var(--mtrl-segmented-button-icon-size)');
  });

  test('label large type on the label, as the typography mixin writes it for a button', () => {
    expect(value('.mtrl-segmented-button__text', 'font-size')).toBe('14px');
    expect(value('.mtrl-segmented-button__text', 'line-height')).toBe('20px');
    expect(value('.mtrl-segmented-button__text', 'font-family')).toStartWith('var(--mtrl-ref-typeface-');
    expect(value('.mtrl-segmented-button__text', 'white-space')).toBe('nowrap');
  });

  test('segments share equal columns as wide as the widest', () => {
    expect(value(group, 'display')).toBe('inline-grid');
    expect(value(group, 'grid-auto-flow')).toBe('column');
    expect(value(group, 'grid-auto-columns')).toBe('1fr');
  });

  test('each segment has a 1dp outline under its content, and neighbours overlap into one line', () => {
    expect(value(group, '--mtrl-segmented-button-outline-width')).toBe('1px');
    expect(value(`${segment}::before`, 'border')).toBe('var(--mtrl-segmented-button-outline-width) solid var(--mtrl-sys-color-outline)');
    expect(value(`${segment}::before`, 'z-index')).toBe('-1');
    expect(value(`${segment}::before`, 'border-radius')).toBe('inherit');
    expect(value(segment, 'isolation')).toBe('isolate');
    expect(value(`${segment} + .mtrl-segmented-button__segment`, 'margin-inline-start')).toBe('calc(-1 * var(--mtrl-segmented-button-outline-width))');
  });

  test('only the outer ends round off, at half the scaled height', () => {
    expect(value(group, '--mtrl-segmented-button-radius')).toBe('calc(var(--mtrl-segmented-button-height-scale) / 2)');
    expect(value(segment, 'border-radius')).toBe('0');
    expect(value(`${segment}:first-child`, 'border-radius')).toBe(`${round} 0 0 ${round}`);
    expect(value(`${segment}:last-child`, 'border-radius')).toBe(`0 ${round} ${round} 0`);
    expect(value(`${segment}:only-child`, 'border-radius')).toBe(round);
  });

  test('right to left mirrors the outer ends', () => {
    const rtl = (position: string) => `:where(.mtrl-rtl) ${segment}:not(:where(.mtrl-ltr, .mtrl-ltr *)):${position}`;
    const block = (position: string) => {
      const start = css.indexOf(`${rtl(position)}, `);
      expect(start).toBeGreaterThan(-1);
      return css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
    };
    expect(block('first-child')).toContain(`border-radius: 0 ${round} ${round} 0;`);
    expect(block('last-child')).toContain(`border-radius: ${round} 0 0 ${round};`);
  });

  test('colours: on-surface unselected, secondary-container selected', () => {
    expect(value(`${segment}::before`, 'background-color')).toBe('transparent');
    expect(value(segment, 'color')).toBe('var(--mtrl-sys-color-on-surface)');
    const selected = '.mtrl-segmented-button .mtrl-segmented-button__segment--selected';
    expect(value(selected, 'color')).toBe('var(--mtrl-sys-color-on-secondary-container)');
    expect(value(`${selected}::before`, 'background-color')).toBe('var(--mtrl-sys-color-secondary-container)');
  });

  test('disabled: content on-surface 38%, outline on-surface 12%', () => {
    expect(value(`${segment}:disabled`, 'color')).toBe('color-mix(in srgb, var(--mtrl-sys-color-on-surface) 38%, transparent)');
    expect(value(`${segment}:disabled::before`, 'border-color')).toBe('color-mix(in srgb, var(--mtrl-sys-color-on-surface) 12%, transparent)');
  });

  test('its own state layer, focus ring and 48dp target', () => {
    expect(value(`${segment}::after`, 'background-color')).toBe('currentColor');
    expect(value(`${segment}::after`, 'opacity')).toBe('0');
    expect(value(`${segment}:hover::after`, 'opacity')).toBe('0.08');
    expect(value(`${segment}:focus-visible::after`, 'opacity')).toBe('0.1');
    expect(value(`${segment}:active:not(:has(> .mtrl-ripple))::after`, 'opacity')).toBe('0.1');
    expect(value(`${segment}:focus-visible`, 'outline')).toBe('3px solid var(--mtrl-sys-color-secondary)');
    expect(value(`${segment}:focus-visible`, 'outline-offset')).toBe('2px');
    expect(value('.mtrl-segmented-button__content::before', 'height')).toBe('48px');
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
    const label = '.mtrl-segmented-button .mtrl-segmented-button__checkmark + .mtrl-segmented-button__text';
    expect(value(label, 'translate')).toBe(`calc(-1 * ${half}) 0`);
    expect(value(label, 'transition')).toStartWith('translate ');
    expect(value('.mtrl-segmented-button .mtrl-segmented-button__segment--selected .mtrl-segmented-button__checkmark + .mtrl-segmented-button__text', 'translate')).toBe('none');
    // right to left moves it the other way, and the selected rule still wins
    const rtl = css.indexOf(`[dir=rtl] ${label}:not(`);
    expect(rtl).toBeGreaterThan(-1);
    expect(css.slice(rtl, css.indexOf('}', rtl))).toContain(`translate: ${half} 0;`);
    expect(rtl).toBeLessThan(css.indexOf('.mtrl-segmented-button__segment--selected .mtrl-segmented-button__checkmark + .mtrl-segmented-button__text'));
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
    for (const name of ['segmented-button-height', 'segmented-button-radius', 'density', 'sys-color-outline', 'sys-color-secondary-container']) {
      expect(names).toContain(`--${prefix}-${name}`);
    }
    expect(compiled).toContain(`.${prefix}-segmented-button`);
  });
}
