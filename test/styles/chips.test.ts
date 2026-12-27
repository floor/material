// The chip's hit targets, keyboard-only focus layer, remove icon geometry,
// disabled avatar and selection motion, in the compiled stylesheet.
import { beforeAll, describe, expect, test } from 'bun:test';
import { compileString } from 'sass';

const root = '.mtrl-chip';
let css: string;
const value = (selector: string, property: string) =>
  Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
    .filter(([, selectors]) => selectors.split(',').some(s => s.trim() === selector))
    .flatMap(([, , declarations]) => Array.from(declarations.matchAll(/([\w-]+):\s*([^;]+);/g)))
    .filter(([, name]) => name === property)
    .map(([, , result]) => result.trim()).pop();

beforeAll(() => {
  css = compileString("@use 'components/chips';", { loadPaths: ['src/styles'] }).css.replace(/\/\*[\s\S]*?\*\//g, '');
});

describe('chip targets and geometry', () => {
  test('targets share the row gap on all pointer types, capped at 48px high by default geometry', () => {
    expect(css).not.toContain('pointer: coarse');
    expect(value(`${root}__action::before`, 'block-size')).toBe('max(48px, 100%)');
    expect(value(`${root}__remove::before`, 'block-size')).toBe('max(48px, 100%)');
    expect(value(`.mtrl-chips__container ${root}__action::before`, 'block-size')).toBe('max(48px, 100%)');
    expect(value(`.mtrl-chips__container ${root}__remove::before`, 'block-size')).toBe('max(48px, 100%)');
    expect(value('.mtrl-chips__container', 'gap')).toBe('var(--mtrl-chips-row-gap, 8px) 8px');
  });

  test('the remove icon sits 8px from the label and 8px from the edge', () => {
    expect(value(`${root}__remove`, 'width')).toBe('calc(18px + 16px)');
    expect(value(`${root}__remove`, 'padding')).toBe('0 8px');
    expect(value(`${root}__remove`, 'justify-content')).toBe('center');
  });

  test('the 1px outline takes no room, so the paddings measure from the edge as in M3', () => {
    expect(value(root, 'border')).toBe('0');
    expect(value(root, 'outline')).toBe('1px solid var(--mtrl-sys-color-outline-variant)');
    expect(value(root, 'outline-offset')).toBe('-1px');
    expect(css).not.toMatch(/border-color/);
  });

  test('a disabled avatar is dimmed to 38%', () => {
    expect(value(`${root}--disabled${root}--avatar ${root}__leading-icon`, 'opacity')).toBe('0.38');
  });

  test('an avatar input chip is fully rounded (CornerFull) in unselected and selected states', () => {
    expect(value(`${root}--input${root}--avatar`, 'border-radius')).toBe('var(--mtrl-sys-shape-corner-full, 9999px)');
  });
});

describe('chip focus and motion', () => {
  test('focus layers follow keyboard focus only', () => {
    expect(css).not.toContain(':focus-within');
    // The selector holds a comma inside :is(), which value() would split, so match it whole.
    // --pointer-focus: a cell focused by a click draws none of it, in any browser.
    expect(css).toMatch(/\.mtrl-chip:is\(:has\(:focus-visible\), :focus-visible\):not\(\.mtrl-chip--disabled\):not\(\.mtrl-chip--pointer-focus\)::after \{\s*opacity: 0\.1;/);
  });

  test('an assist chip\'s focus outline is on-surface: no focus rule that reaches an assist chip paints on-surface-variant, and the assist rule comes last', () => {
    const rules = Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
      .map(([, selector, declarations], index) => ({ selector: selector.trim(), declarations, index }));
    const focusOutline = rules.filter(({ selector, declarations }) =>
      declarations.includes('outline-color:') && /focus-visible|:has\(/.test(selector) && selector.includes('.mtrl-chip'));
    // A rule reaches an assist chip unless it excludes assist chips or names the assist modifier itself.
    const reachesAssist = focusOutline.filter(({ selector }) =>
      !selector.includes(':not(.mtrl-chip--assist)') && !selector.includes('.mtrl-chip--assist'));
    for (const { selector, declarations } of focusOutline.filter(r => !r.selector.includes('.mtrl-chip--assist'))) {
      if (declarations.includes('outline-color: var(--mtrl-sys-color-on-surface-variant)')) expect(selector).toContain(':not(.mtrl-chip--assist)');
    }
    const assist = rules.filter(({ selector, declarations }) =>
      selector.includes('.mtrl-chip--assist') && declarations.includes('outline-color: var(--mtrl-sys-color-on-surface)'));
    expect(assist.length).toBeGreaterThan(0);
    const last = Math.max(...reachesAssist.map(r => r.index));
    expect(assist.at(-1)!.index).toBeGreaterThan(last);
  });

  test('the focus ring is md.comp.focus-ring: 3px at a 2px offset, on buttons and on a focused cell', () => {
    expect(value(`${root}__action:focus-visible`, 'outline')).toBe('3px solid var(--mtrl-sys-color-secondary)');
    expect(value(`${root}__action:focus-visible`, 'outline-offset')).toBe('2px');
    expect(value(`${root}:focus-visible:not(${root}--pointer-focus)::before`, 'border')).toBe('3px solid var(--mtrl-sys-color-secondary)');
    expect(value(`${root}:focus-visible:not(${root}--pointer-focus)::before`, 'inset')).toBe('-5px');
  });

  test('a leading icon or checkmark opens on the fast spatial spring and fades, once the chip has changed', () => {
    const transition = value(`${root}--motion ${root}__leading-icon`, 'transition') ?? '';
    expect(transition).toMatch(/^width 425ms linear\(/);
    expect(transition).toContain('allow-discrete');
    expect(css).toMatch(/@starting-style\s*\{\s*\.mtrl-chip--motion \.mtrl-chip__leading-icon, \.mtrl-chip--motion \.mtrl-chip__checkmark\s*\{\s*width: 0;/);
  });

  test('when a leading icon and checkmark swap, the icon slot stays open and only opacity cross-fades', () => {
    const swapTransition = value(`${root}--motion${root}--swap ${root}__leading-icon`, 'transition') ?? '';
    expect(swapTransition).toMatch(/^opacity 350ms linear\(/);
    expect(swapTransition).toContain('visibility 0s');
    expect(swapTransition).not.toContain('width');
    expect(value(`${root}--motion${root}--swap ${root}__action`, 'transition')).toBe('none');
    expect(value(`${root}--swap ${root}__leading-icon[hidden]`, 'display')).toBe('inline-flex');
    expect(value(`${root}--swap ${root}__leading-icon[hidden]`, 'visibility')).toBe('hidden');
    expect(value(`${root}--swap ${root}__leading-icon[hidden]`, 'margin-inline-end')).toBe('calc(-1 * 18px)');
    expect(value(`${root}--swap ${root}__checkmark[hidden]`, 'margin-inline-start')).toBe('calc(-1 * (18px + var(--mtrl-chip-icon-gap, 8px)))');
  });

  test('nothing animates the first render: no transition or starting style outside --motion', () => {
    expect(value(`${root}__leading-icon`, 'transition')).toBeUndefined();
    expect(value(`${root}__action`, 'transition')).toBeUndefined();
    expect(css).not.toMatch(/@starting-style\s*\{\s*\.mtrl-chip__/);
  });
});

describe('trailing action and dragged state', () => {
  test('a filter chip\'s trailing button takes the remove button\'s place and target', () => {
    expect(value(`${root}__trailing-action`, 'width')).toBe('calc(18px + 16px)');
    expect(value(`${root}__trailing-action::before`, 'inset-inline-start')).toBe('-8px');
    expect(value(`${root}__trailing-action::before`, 'inset-inline-end')).toBe('-6px');
  });

  test('dragged: elevation level 4 and a 0.16 layer', () => {
    expect(value(`${root}--dragged`, 'box-shadow')).toBeDefined();
    expect(value(`${root}--dragged:not(${root}--disabled)::after`, 'opacity')).toBe('0.16');
  });

  test('a dragged input chip paints its trailing icon primary (Unselected/SelectedDraggedTrailingIconColor) and selected leading icon on-secondary-container (SelectedDraggedLeadingIconColor)', () => {
    expect(value(`${root}--input:not(${root}--disabled)${root}--dragged`, '--mtrl-chip-trailing-color')).toBe('var(--mtrl-sys-color-primary)');
    expect(value(`${root}--input:not(${root}--disabled)${root}--selected${root}--dragged`, '--mtrl-chip-leading-color')).toBe('var(--mtrl-sys-color-on-secondary-container)');
  });

  test('a filter chip pressed state layer previews the opposite selection state', () => {
    expect(value(`${root}--filter:not(${root}--disabled):not(${root}--selected) .mtrl-ripple-wave`, 'background-color')).toBe('var(--mtrl-sys-color-on-secondary-container)');
    expect(value(`${root}--filter${root}--selected:not(${root}--disabled) .mtrl-ripple-wave`, 'background-color')).toBe('var(--mtrl-sys-color-on-surface-variant)');
  });
});

describe('the secondary action mirrors in every artefact', () => {
  // Adopted sheets keep logical insets. The public stylesheets use physical
  // sides and mirror them using the runtime direction markers.
  const compileArms = (): string =>
    compileString(
      `@use 'abstract/emit' as config with ($direction-arms: true);\n@use 'components/chips';`,
      { loadPaths: ['src/styles'] },
    ).css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/,\n/g, ', ');

  test('the adopted sheets keep the logical corners and no arm', () => {
    expect(value(`${root}__remove`, 'border-start-start-radius')).toBe('0');
    expect(value(`${root}__remove`, 'border-end-start-radius')).toBe('0');
    // The icon mirror may set the direction sign, but the adopted sheet
    // must keep chip geometry logical without any RTL-specific rules.
    const rtlRules = Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
      .filter(([, selectors]) => selectors.includes('.mtrl-rtl') || selectors.includes('[dir=rtl]'))
      .map(([, selectors, declarations]) => ({
        selectors: selectors.split(',').map(selector => selector.trim()),
        declarations: declarations.trim(),
      }));
    expect(rtlRules).toEqual([{
      selectors: ['[dir=rtl]', ':host([dir=rtl])', '.mtrl-rtl', ':host(.mtrl-rtl)'],
      declarations: '--mtrl-dir-sign: -1;',
    }]);
  });

  test('the lowered artefacts write the physical pair, both mirrored forms one arm', () => {
    const arms = compileArms();
    expect(arms).toContain('.mtrl-chip__remove, .mtrl-chip__trailing-action {');
    expect(arms).toContain('border-top-left-radius: 0;');
    expect(arms).toContain('border-bottom-left-radius: 0;');
    // One prelude, both subjects: the marker forms the runtime reflects plus
    // the attribute, the subject list bare so a mark on the chip root reaches
    // its parts. `inherit` restates the chip's radius before the end corners
    // are zeroed.
    expect(arms).toContain(
      ":where(.mtrl-rtl, :host(.mtrl-rtl), [dir=rtl]) :is(.mtrl-chip__remove, .mtrl-chip__trailing-action):not(.mtrl-ltr *) {" +
        '\n  border-radius: inherit;\n  border-top-right-radius: 0;\n  border-bottom-right-radius: 0;\n}',
    );
    // No logical corner property is left for a bundler to lower into :lang().
    expect(arms).not.toMatch(/border-(start|end)-(start|end)-radius/);
  });

  test('the target reaches 8px inward and 6px past the chip edge, and mirrors with direction', () => {
    expect(value(`${root}__remove::before`, 'inset-inline-start')).toBe('-8px');
    expect(value(`${root}__remove::before`, 'inset-inline-end')).toBe('-6px');
    const arms = compileArms();
    expect(arms).toContain('.mtrl-chip__remove::before, .mtrl-chip__trailing-action::before {\n  left: -8px;\n  right: -6px;\n}');
    // WebKit requires the direction guard on the button, before ::before.
    const selectors = ["remove", "trailing-action"].flatMap(part =>
      [":where(.mtrl-rtl)", ":where(:host(.mtrl-rtl))", "[dir=rtl]"].map(ancestor =>
        `${ancestor} .mtrl-chip__${part}:not(:where(.mtrl-ltr, .mtrl-ltr *))::before`
      )
    );
    expect(arms).toContain(`${selectors.join(", ")} {\n  left: -6px;\n  right: -8px;\n}`);
    expect(arms).not.toMatch(/inset-inline-(start|end)/);
  });
});
