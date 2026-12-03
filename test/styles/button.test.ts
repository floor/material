// test/styles/button.test.ts
//
// Pins the compiled button stylesheet to the Material 3 button tokens
// (Compose Material 3 Button*Tokens.kt and ButtonDefaults).
import { describe, test, expect, beforeAll } from 'bun:test';
import { compileString } from 'sass';

let css = '';

/** Returns the declarations of the first rule whose selector list matches. */
const rule = (selector: string): string => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const match = css.match(new RegExp(`(^|\\n)${escaped}\\s*\\{([^}]*)\\}`));
  return match ? match[2] : '';
};

const rules = (selector: string): string[] => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return Array.from(css.matchAll(new RegExp(`(^|\\n)${escaped}\\s*\\{([^}]*)\\}`, 'g')), (m) => m[2]);
};

const declaration = (block: string, property: string): string | undefined => {
  const match = block.match(new RegExp(`(?:^|;|\\n)\\s*${property}\\s*:\\s*([^;]+);`));
  return match?.[1].trim();
};

/** Last value declared for a property across every rule with that selector. */
const value = (selector: string, property: string): string | undefined =>
  rules(selector)
    .map((block) => declaration(block, property))
    .filter((v): v is string => v !== undefined)
    .pop();

const toolbarPadding = (fallback: string): string => `var(--mtrl-button-toolbar-padding, ${fallback})`;

beforeAll(() => {
  css = compileString(`@use 'components/button';`, {
    loadPaths: ['src/styles'],
    style: 'expanded',
  }).css.replace(/,\n/g, ', ');
});

describe('button stylesheet: sizes (ButtonXSmall…XLargeTokens.kt)', () => {
  // The token heights are the size's base; the scale's property lowers each
  // 4dp a step, with a 28dp floor for small buttons and 32dp for other sizes.
  const density = (base: string, floor = 32) => `max(${floor}px, ${base} + 4px * var(--mtrl-density, 0))`;
  const sizes: Record<string, { height: string; padding: string; gap: string; icon: string; font: string }> = {
    xs: { height: '32px', padding: '12px', gap: '4px', icon: '20px', font: '14px' },
    s: { height: '40px', padding: '16px', gap: '8px', icon: '20px', font: '14px' },
    m: { height: '56px', padding: '24px', gap: '8px', icon: '24px', font: '16px' },
    l: { height: '96px', padding: '48px', gap: '12px', icon: '32px', font: '24px' },
    xl: { height: '136px', padding: '64px', gap: '16px', icon: '40px', font: '32px' },
  };

  for (const [size, expected] of Object.entries(sizes)) {
    test(`${size}: container, spacing, icon and label`, () => {
      const block = rule(`.mtrl-button--${size}`);
      expect(declaration(block, 'height')).toBe(density(expected.height, size === 's' ? 28 : 32));
      expect(declaration(block, 'padding')).toBe(`0 ${toolbarPadding(expected.padding)}`);
      expect(declaration(block, 'gap')).toBe(expected.gap);
      expect(declaration(block, 'font-size')).toBe(expected.font);
      expect(value(`.mtrl-button--${size} .mtrl-button__icon, .mtrl-button--${size} .mtrl-button__progress, .mtrl-button--${size} .mtrl-button__progress.mtrl-progress`, 'width')).toBe(expected.icon);
    });
  }

  test('the default button is the s size', () => {
    const block = rule('.mtrl-button');
    expect(declaration(block, 'height')).toBe(density('40px', 28));
    expect(declaration(block, 'padding')).toBe(`0 ${toolbarPadding('16px')}`);
    expect(declaration(block, 'min-width')).toBe('var(--mtrl-button-toolbar-min-width, 58px)');
    expect(declaration(block, 'border-radius')).toBe('var(--mtrl-button-shape, max(14px, 20px + 2px * var(--mtrl-density, 0)))');
  });

  test('every size extends the hit area to a 48dp target', () => {
    // One base rule covers every size: a container the scale takes under 48dp
    // still reaches the target.
    const block = rule('.mtrl-button::after');
    expect(declaration(block, 'height')).toBe('48px');
    expect(declaration(block, 'left')).toBe('0');
    expect(declaration(block, 'right')).toBe('0');
    expect(rule('.mtrl-button--m::after')).toBe('');
  });
});

describe('button stylesheet: shapes', () => {
  // Shapes read through the --mtrl-button-shape* hooks so a container can override them
  const shape = (v: string) => `var(--mtrl-button-shape, ${v})`;
  const pressedShape = (v: string) => `var(--mtrl-button-shape-pressed, ${v})`;
  const selectedShape = (v: string) => `var(--mtrl-button-shape-selected, ${v})`;
  // Square and pressed are corner tokens; round is half the height
  const corner = (size: string, v: string) => `var(--mtrl-sys-shape-corner-${size}, ${v})`;

  test('square container shape per size', () => {
    expect(value('.mtrl-button--xs.mtrl-button--square', 'border-radius')).toBe(shape(corner('medium', '12px')));
    expect(value('.mtrl-button--s.mtrl-button--square', 'border-radius')).toBe(shape(corner('medium', '12px')));
    expect(value('.mtrl-button--m.mtrl-button--square', 'border-radius')).toBe(shape(corner('large', '16px')));
    expect(value('.mtrl-button--l.mtrl-button--square', 'border-radius')).toBe(shape(corner('extra-large', '28px')));
    expect(value('.mtrl-button--xl.mtrl-button--square', 'border-radius')).toBe(shape(corner('extra-large', '28px')));
  });

  test('round container shape per size is half the height, not a large number', () => {
    // A pill written as 9999px paints correctly but animates as a step: the
    // interpolated value stays above half the height for nearly the whole
    // transition, so the press morph held the pill and then snapped square.
    // Half the height is the same pill and a real animation; density moves the
    // radius half as far as the height (2dp a step), so it stays half of it.
    const round = (size: string) => value(`.mtrl-button--${size}`, 'border-radius');
    const half = (base: string, floor = 16) => `max(${floor}px, ${base} + 2px * var(--mtrl-density, 0))`;
    expect(round('xs')).toBe(shape(half('16px')));
    expect(round('s')).toBe(shape(half('20px', 14)));
    expect(round('m')).toBe(shape(half('28px')));
    expect(round('l')).toBe(shape(half('48px')));
    expect(round('xl')).toBe(shape(half('68px')));

    // Each is exactly half the container height the size test asserts
    const heights: Record<string, number> = { xs: 32, s: 40, m: 56, l: 96, xl: 136 };
    for (const [size, height] of Object.entries(heights)) {
      const declared = value(`.mtrl-button--${size}`, 'border-radius');
      expect(declared).toBe(shape(half(`${height / 2}px`, size === 's' ? 14 : 16)));
    }
  });

  test('no button corner is written as an unanimatable pill', () => {
    // 9999px anywhere in this stylesheet reintroduces the snap
    expect(css).not.toContain('9999px');
  });

  test('a selected small square toggle uses CornerMedium', () => {
    expect(value('.mtrl-button--toggle.mtrl-button--selected.mtrl-button--square.mtrl-button--s', 'border-radius'))
      .toBe(selectedShape(corner('medium', '12px')));
  });

  test('other selected square toggles round to half their heights', () => {
    for (const [size, radius] of Object.entries({ xs: '16px', m: '28px', l: '48px', xl: '68px' })) {
      expect(
        value(`.mtrl-button--toggle.mtrl-button--selected.mtrl-button--square.mtrl-button--${size}`, 'border-radius')
      ).toBe(selectedShape(`max(16px, ${radius} + 2px * var(--mtrl-density, 0))`));
    }
  });

  test('pressed container shape per size', () => {
    const pressed = (size: string) =>
      value(`.mtrl-button--${size}:active, .mtrl-button--${size}.mtrl-button--active`, 'border-radius');
    expect(pressed('xs')).toBe(pressedShape(corner('small', '8px')));
    expect(pressed('s')).toBe(pressedShape(corner('small', '8px')));
    expect(pressed('m')).toBe(pressedShape(corner('medium', '12px')));
    expect(pressed('l')).toBe(pressedShape(corner('large', '16px')));
    expect(pressed('xl')).toBe(pressedShape(corner('large', '16px')));
  });

  test('the pressed shape is declared after the square shape', () => {
    expect(css.indexOf('.mtrl-button--s:active')).toBeGreaterThan(css.indexOf('.mtrl-button--s.mtrl-button--square'));
  });
});

describe('button stylesheet: colour styles', () => {
  test('content colour per style', () => {
    expect(value('.mtrl-button--filled', 'color')).toBe('var(--mtrl-sys-color-on-primary)');
    expect(value('.mtrl-button--filled', 'background-color')).toBe('var(--mtrl-sys-color-primary)');
    expect(value('.mtrl-button--elevated', 'color')).toBe('var(--mtrl-sys-color-primary)');
    expect(value('.mtrl-button--elevated', 'background-color')).toBe('var(--mtrl-sys-color-surface-container-low)');
    expect(value('.mtrl-button--tonal', 'color')).toBe('var(--mtrl-sys-color-on-secondary-container)');
    expect(value('.mtrl-button--tonal', 'background-color')).toBe('var(--mtrl-sys-color-secondary-container)');
    expect(value('.mtrl-button--outlined', 'color')).toBe('var(--mtrl-sys-color-on-surface-variant)');
    expect(value('.mtrl-button--outlined', 'border')).toBe('1px solid var(--mtrl-sys-color-outline-variant)');
    expect(value('.mtrl-button--text', 'color')).toBe('var(--mtrl-button-text-color, var(--mtrl-sys-color-primary))');
  });

  test('outline width grows with the size', () => {
    expect(value('.mtrl-button--m.mtrl-button--outlined', 'border-width')).toBe('1px');
    expect(value('.mtrl-button--l.mtrl-button--outlined', 'border-width')).toBe('2px');
    expect(value('.mtrl-button--xl.mtrl-button--outlined', 'border-width')).toBe('3px');
  });

  // One ::before in currentColor for every style; the states change only
  // its opacity. Each style's content role, set as `color`, is the layer's colour.
  test('state layers use the content colour at the hover, focus and pressed opacity', () => {
    expect(value('.mtrl-button::before', 'background-color')).toBe('currentColor');
    expect(value('.mtrl-button::before', 'opacity')).toBe('0');
    expect(value('.mtrl-button:hover::before', 'opacity')).toBe('0.08');
    expect(value('.mtrl-button:focus-visible::before', 'opacity')).toBe('0.1');
    expect(value('.mtrl-button:active:not(:has(> .mtrl-ripple))::before, .mtrl-button--active:not(:has(> .mtrl-ripple))::before', 'opacity')).toBe('0.1');

    expect(value('.mtrl-button--filled', 'color')).toBe('var(--mtrl-sys-color-on-primary)');
    expect(value('.mtrl-button--elevated', 'color')).toBe('var(--mtrl-sys-color-primary)');
    expect(value('.mtrl-button--tonal', 'color')).toBe('var(--mtrl-sys-color-on-secondary-container)');
    expect(value('.mtrl-button--outlined', 'color')).toBe('var(--mtrl-sys-color-on-surface-variant)');
    expect(value('.mtrl-button--text', 'color')).toBe('var(--mtrl-button-text-color, var(--mtrl-sys-color-primary))');

    // No style or toggle state paints a layer colour of its own.
    const layerColours = Array.from(css.matchAll(/([^{}]*::before)\s*\{([^}]*)\}/g))
      .filter((m) => /background-color/.test(m[2]!))
      .map((m) => m[1]!.trim());
    expect(layerColours).toEqual(['.mtrl-button::before']);
  });

  test('text button padding', () => {
    expect(value('.mtrl-button--text', 'padding')).toBe(`0 ${toolbarPadding('12px')}`);
    expect(value('.mtrl-button--text.mtrl-button--icon', 'padding-inline')).toBe(`${toolbarPadding('12px')} ${toolbarPadding('16px')}`);
    expect(value('.mtrl-button--text.mtrl-button--m', 'padding')).toBe(`0 ${toolbarPadding('24px')}`);
  });

  test('small button keeps 12dp on the icon side', () => {
    expect(value('.mtrl-button--s.mtrl-button--icon', 'padding-inline-start')).toBe(toolbarPadding('12px'));
  });
});

describe('button stylesheet: states', () => {
  test('disabled uses on-surface roles', () => {
    const block = rule('.mtrl-button:disabled');
    expect(declaration(block, 'color')).toBe('color-mix(in srgb, var(--mtrl-sys-color-on-surface-variant) 38%, transparent)');
    expect(declaration(block, 'background-color')).toBe('color-mix(in srgb, var(--mtrl-sys-color-on-surface) 10%, transparent)');
    expect(value('.mtrl-button--outlined:disabled', 'background-color')).toBe('transparent');
    expect(value('.mtrl-button--text:disabled', 'background-color')).toBe('transparent');
    expect(css).not.toContain('on-surface-dim');
  });

  test('focus ring is 3px secondary, 2px outside the container', () => {
    const block = rule('.mtrl-button:focus-visible');
    expect(declaration(block, 'outline')).toBe('3px solid var(--mtrl-sys-color-secondary)');
    expect(declaration(block, 'outline-offset')).toBe('2px');
  });

  test('elevation: filled and tonal rise to level 1 on hover, elevated rests at 1 and rises to 2', () => {
    expect(value('.mtrl-button--filled:hover', 'box-shadow')).toContain('0px 1px 3px 1px');
    expect(value('.mtrl-button--tonal:hover', 'box-shadow')).toContain('0px 1px 3px 1px');
    expect(value('.mtrl-button--elevated', 'box-shadow')).toContain('0px 1px 3px 1px');
    expect(value('.mtrl-button--elevated:hover', 'box-shadow')).toContain('0px 2px 6px 2px');
  });

  test('progress no longer forces a shape or padding', () => {
    expect(css).not.toMatch(/--progress[^{]*\{[^}]*border-radius/);
  });

  test('icon-only is not a button style: that action is an icon button', () => {
    expect(css).not.toMatch(/mtrl-button--icon-only/);
  });
});

describe('button stylesheet: toggle buttons (ToggleButtonDefaults)', () => {
  test('unselected filled toggle drops to surface-container', () => {
    expect(value('.mtrl-button--toggle.mtrl-button--filled', 'background-color')).toBe('var(--mtrl-sys-color-surface-container)');
    expect(value('.mtrl-button--toggle.mtrl-button--filled', 'color')).toBe('var(--mtrl-sys-color-on-surface-variant)');
  });

  test('selected colours per style', () => {
    const selected = (variant: string, property: string) =>
      value(`.mtrl-button--toggle.mtrl-button--selected.mtrl-button--${variant}`, property);
    expect(selected('filled', 'background-color')).toBe('var(--mtrl-sys-color-primary)');
    expect(selected('filled', 'color')).toBe('var(--mtrl-sys-color-on-primary)');
    expect(selected('elevated', 'background-color')).toBe('var(--mtrl-sys-color-primary)');
    expect(selected('tonal', 'background-color')).toBe('var(--mtrl-toolbar-item-selected-tonal-container, var(--mtrl-sys-color-secondary))');
    expect(selected('tonal', 'color')).toBe('var(--mtrl-toolbar-item-selected-tonal-color, var(--mtrl-sys-color-on-secondary))');
    expect(selected('outlined', 'background-color')).toBe('var(--mtrl-sys-color-inverse-surface)');
    expect(selected('outlined', 'color')).toBe('var(--mtrl-sys-color-inverse-on-surface)');
    expect(selected('outlined', 'border-color')).toBe('transparent');
    expect(rule('.mtrl-button--toggle.mtrl-button--selected.mtrl-button--text')).toBe('');
  });

  test('selected swaps the resting shape', () => {
    expect(value('.mtrl-button--toggle.mtrl-button--selected.mtrl-button--s', 'border-radius')).toBe('var(--mtrl-button-shape-selected, var(--mtrl-sys-shape-corner-medium, 12px))');
    expect(value('.mtrl-button--toggle.mtrl-button--selected.mtrl-button--m', 'border-radius')).toBe('var(--mtrl-button-shape-selected, var(--mtrl-sys-shape-corner-large, 16px))');
    expect(value('.mtrl-button--toggle.mtrl-button--selected.mtrl-button--xl', 'border-radius')).toBe('var(--mtrl-button-shape-selected, var(--mtrl-sys-shape-corner-extra-large, 28px))');
    expect(value('.mtrl-button--toggle.mtrl-button--selected.mtrl-button--square.mtrl-button--s', 'border-radius'))
      .toBe('var(--mtrl-button-shape-selected, var(--mtrl-sys-shape-corner-medium, 12px))');
    expect(css.indexOf('.mtrl-button--toggle.mtrl-button--selected.mtrl-button--square')).toBeGreaterThan(
      css.indexOf('.mtrl-button--toggle.mtrl-button--selected.mtrl-button--xl'),
    );
  });

  test('selected buttons still take the pressed shape', () => {
    expect(value('.mtrl-button--toggle.mtrl-button--selected.mtrl-button--s:active, .mtrl-button--toggle.mtrl-button--selected.mtrl-button--s.mtrl-button--active', 'border-radius')).toBe('var(--mtrl-button-shape-pressed, var(--mtrl-sys-shape-corner-small, 8px))');
  });

  test('disabled toggle buttons keep the disabled roles', () => {
    const block = rule('.mtrl-button--toggle:disabled, .mtrl-button--toggle.mtrl-button--selected:disabled');
    expect(declaration(block, 'background-color')).toBe('color-mix(in srgb, var(--mtrl-sys-color-on-surface) 10%, transparent)');
    expect(value('.mtrl-button--toggle.mtrl-button--outlined:disabled', 'background-color')).toBe('transparent');
  });

  test('the shape morph rides the fast spatial spring and colours the effects spring', () => {
    const transition = value('.mtrl-button', 'transition') ?? '';
    expect(transition).toMatch(/border-radius 425ms linear\(/);
    expect(transition).toMatch(/background-color 250ms linear\(/);
    expect(transition).not.toContain('cubic-bezier');
  });
});
