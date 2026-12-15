// test/styles/dialog.test.ts
//
// The dialog stylesheet against the M3 measurements (DialogTokens.kt and
// m3.material.io/components/dialogs/specs).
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
  css = compileString(`@use 'components/dialog';`, { loadPaths: ['src/styles'], style: 'expanded' }).css.replace(/,\n/g, ', ');
});

describe('dialog stylesheet', () => {
  test('the container is surface-container-high at level 3 with a 28dp corner', () => {
    expect(value('.mtrl-dialog', 'background-color')).toBe('var(--mtrl-sys-color-surface-container-high)');
    expect(value('.mtrl-dialog', 'color')).toBe('var(--mtrl-sys-color-on-surface)');
    expect(value('.mtrl-dialog', 'border-radius')).toBe('var(--mtrl-sys-shape-corner-extra-large, 28px)');
    expect(value('.mtrl-dialog', 'box-shadow')).toBe('0px 1px 3px rgba(0, 0, 0, 0.3), 0px 4px 8px 3px rgba(0, 0, 0, 0.15)');
    expect(value('.mtrl-dialog', 'min-width')).toBe('280px');
    expect(value('.mtrl-dialog', 'max-width')).toBe('560px');
  });

  test('no basic dialog is wider than 560dp', () => {
    expect(value('.mtrl-dialog--small', 'max-width')).toBe('360px');
    expect(value('.mtrl-dialog--medium', 'max-width')).toBe('560px');
    expect(value('.mtrl-dialog--large', 'max-width')).toBe('560px');
  });

  test('24dp round the edge, 16dp title to body, 24dp body to actions', () => {
    expect(value('.mtrl-dialog__header', 'padding')).toBe('24px 24px 16px 24px');
    expect(value('.mtrl-dialog__content', 'padding')).toBe('0 24px');
    expect(value('.mtrl-dialog__footer', 'padding')).toBe('24px 24px 24px 24px');
    // a dialog with no actions still keeps its 24dp underneath
    expect(value('.mtrl-dialog__content:last-child', 'padding-bottom')).toBe('24px');
    expect(value('.mtrl-dialog__footer', 'gap')).toBe('8px');
  });

  test('the headline and the supporting text take their roles', () => {
    expect(value('.mtrl-dialog__header-title', 'color')).toBe('var(--mtrl-sys-color-on-surface)');
    expect(value('.mtrl-dialog__header-title', 'font-size')).toBe('24px');
    expect(value('.mtrl-dialog__content', 'color')).toBe('var(--mtrl-sys-color-on-surface-variant)');
  });

  test('the hero icon takes the with-icon tokens and centers the basic dialog', () => {
    // md.comp.dialog.with-icon.icon.color = Secondary and icon.size = 24dp
    // (DialogTokens.kt:52,65 at pin 08ec699d); measurements: padding between
    // icon and title 16dp, alignment with icon Center-aligned (m3 dialogs specs).
    expect(value('.mtrl-dialog__icon', 'color')).toBe('var(--mtrl-sys-color-secondary)');
    expect(value('.mtrl-dialog__icon', 'width')).toBe('24px');
    expect(value('.mtrl-dialog__icon', 'height')).toBe('24px');
    // A plain SVG without its own fill paints in the secondary role.
    expect(value('.mtrl-dialog__icon', 'fill')).toBe('currentColor');
    expect(value('.mtrl-dialog__icon svg', 'width')).toBe('100%');
    expect(value('.mtrl-dialog__icon svg', 'height')).toBe('100%');
    const slotted = '.mtrl-dialog__icon > slot[name=icon]::slotted(svg)';
    expect(value(slotted, 'width')).toBe('100%');
    expect(value(slotted, 'height')).toBe('100%');
    expect(value('.mtrl-dialog--with-icon .mtrl-dialog__header', 'flex-direction')).toBe('column');
    expect(value('.mtrl-dialog--with-icon .mtrl-dialog__header', 'align-items')).toBe('center');
    expect(value('.mtrl-dialog--with-icon .mtrl-dialog__header', 'gap')).toBe('16px');
    expect(value('.mtrl-dialog--with-icon .mtrl-dialog__header', 'text-align')).toBe('center');
    expect(value('.mtrl-dialog--with-icon .mtrl-dialog__content', 'text-align')).toBe('center');
  });

  test('a full-screen dialog has a 56dp header and action bar and no corner', () => {
    expect(value('.mtrl-dialog--fullscreen', 'border-radius')).toBe('0');
    expect(value('.mtrl-dialog--fullscreen .mtrl-dialog__header', 'min-height')).toBe('56px');
    expect(value('.mtrl-dialog--fullscreen .mtrl-dialog__footer', 'min-height')).toBe('56px');
    // the close affordance leads
    expect(value('.mtrl-dialog--fullscreen .mtrl-dialog__header-close', 'order')).toBe('-1');
    expect(value('.mtrl-dialog--fullscreen .mtrl-dialog__header-title', 'text-align')).toBe('start');
  });

  test('it grows into place, and reduced motion drops the movement without shouting', () => {
    // material-web slides the dialog down 50px as its surface grows from
    // 35% of its height; here the growth is a scale from the top, as the menu
    expect(value('.mtrl-dialog', 'transform')).toBe('translateY(-50px) scaleY(0.35)');
    expect(value('.mtrl-dialog', 'transform-origin')).toBe('top center');
    expect(value('.mtrl-dialog--visible', 'transform')).toBe('translateY(0) scaleY(1)');
    expect(css).not.toContain('scaleY(0)');
    expect(css).not.toContain('!important');
    expect(css).toMatch(/prefers-reduced-motion: reduce\)\s*\{[\s\S]{0,400}?transform: none;/);
  });

  test('the scrim covers the window and sits under the modal layer', () => {
    expect(value('.mtrl-dialog__overlay', 'position')).toBe('fixed');
    // the scrim fades on its colour, not on opacity: the dialog is its child
    expect(value('.mtrl-dialog__overlay', 'background-color')).toBe('transparent');
    expect(value('.mtrl-dialog__overlay--visible', 'background-color')).toContain('var(--mtrl-sys-color-scrim');
    expect(value('.mtrl-dialog__overlay', 'z-index')).toBe('1000');
  });
});
