// test/components/select/variants.test.ts
//
// The select's field variants and the popup that follows them, in JSDOM.
import { describe, test, expect, beforeEach } from "bun:test";
import { JSDOM } from "jsdom";

const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
const g = globalThis as any;
g.window = dom.window;
g.document = dom.window.document;
g.HTMLElement = dom.window.HTMLElement;
g.HTMLInputElement = dom.window.HTMLInputElement;
g.Element = dom.window.Element;
g.Node = dom.window.Node;
g.Event = dom.window.Event;
g.MouseEvent = dom.window.MouseEvent;
g.KeyboardEvent = dom.window.KeyboardEvent;
g.CustomEvent = dom.window.CustomEvent;
g.MutationObserver = dom.window.MutationObserver;
g.getComputedStyle = dom.window.getComputedStyle.bind(dom.window);
g.requestAnimationFrame = (cb: FrameRequestCallback) => setTimeout(() => cb(Date.now()), 0);
g.ResizeObserver = class { observe() {} disconnect() {} unobserve() {} };

import createSelect from '../../../src/components/select';
import type { SelectMenuVariantOwner } from '../../../src/components/select/features';

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const options = [{ id: 'apple', text: 'Apple' }, { id: 'pear', text: 'Pear' }];

const mounted = (config: Record<string, unknown> = {}) => {
  const select = createSelect({ label: 'Fruit', options, ...config } as any);
  document.body.append(select.element);
  return select;
};

const menuFor = (select: ReturnType<typeof mounted>) =>
  select.element.querySelector<HTMLElement>('.mtrl-menu')!;

beforeEach(() => { document.body.innerHTML = ''; });

describe('select variants', () => {
  test('defaults to the TextField default, Expressive filled', () => {
    const select = mounted();
    expect(select.element.classList.contains('mtrl-text-field--filled')).toBe(true);
    expect(select.element.classList.contains('mtrl-text-field--outlined')).toBe(false);
    expect(select.element.classList.contains('mtrl-text-field--baseline')).toBe(false);
    select.destroy();
  });

  test('baseline sets the baseline field class', () => {
    const select = mounted({ variant: 'baseline' });
    expect(select.element.classList.contains('mtrl-text-field--baseline')).toBe(true);
    expect(select.element.classList.contains('mtrl-text-field--filled')).toBe(false);
    select.destroy();
  });

  test('baseline defaults the popup to the baseline menu', async () => {
    const select = mounted({ variant: 'baseline' });
    select.open();
    await wait(200);
    const menu = menuFor(select);
    expect(menu.classList.contains('mtrl-menu--vertical')).toBe(false);
    expect(menu.classList.contains('mtrl-select__menu--baseline-surface')).toBe(true);
    select.destroy();
  });

  test('filled and outlined default the popup to the expressive menu', async () => {
    for (const variant of ['filled', 'outlined'] as const) {
      const select = mounted({ variant });
      select.open();
      await wait(200);
      const menu = menuFor(select);
      expect(menu.classList.contains('mtrl-menu--vertical')).toBe(true);
      expect(menu.classList.contains('mtrl-select__menu--baseline-surface')).toBe(false);
      select.destroy();
      document.body.innerHTML = '';
    }
  });

  test('an explicit popupSurface wins over the variant default', async () => {
    const baseline = mounted({ variant: 'baseline', popupSurface: 'expressive' });
    baseline.open();
    await wait(200);
    expect(menuFor(baseline).classList.contains('mtrl-menu--vertical')).toBe(true);
    expect(menuFor(baseline).classList.contains('mtrl-select__menu--baseline-surface')).toBe(false);
    baseline.destroy();
    document.body.innerHTML = '';

    const filled = mounted({ variant: 'filled', popupSurface: 'baseline' });
    filled.open();
    await wait(200);
    expect(menuFor(filled).classList.contains('mtrl-menu--vertical')).toBe(false);
    expect(menuFor(filled).classList.contains('mtrl-select__menu--baseline-surface')).toBe(true);
    filled.destroy();
  });

  test('an explicit menu.variant wins over the variant default', async () => {
    const baseline = mounted({ variant: 'baseline', menu: { variant: 'vertical' } });
    baseline.open();
    await wait(200);
    expect(menuFor(baseline).classList.contains('mtrl-menu--vertical')).toBe(true);
    expect(menuFor(baseline).classList.contains('mtrl-select__menu--baseline-surface')).toBe(false);
    baseline.destroy();
    document.body.innerHTML = '';

    const filled = mounted({ variant: 'filled', menu: { variant: 'baseline' } });
    filled.open();
    await wait(200);
    expect(menuFor(filled).classList.contains('mtrl-menu--vertical')).toBe(false);
    expect(menuFor(filled).classList.contains('mtrl-select__menu--baseline-surface')).toBe(true);
    filled.destroy();
  });

  test('a live variant change moves a loaded or unloaded menu unless popupSurface is explicit', async () => {
    const select = mounted({ variant: 'baseline' });
    const owner = select as unknown as SelectMenuVariantOwner;
    owner.selectMenuVariant?.('filled');
    select.open();
    await wait(200);
    expect(menuFor(select).classList.contains('mtrl-menu--vertical')).toBe(true);
    expect(menuFor(select).classList.contains('mtrl-select__menu--baseline-surface')).toBe(false);
    owner.selectMenuVariant?.('baseline');
    expect(menuFor(select).classList.contains('mtrl-menu--vertical')).toBe(false);
    expect(menuFor(select).classList.contains('mtrl-select__menu--baseline-surface')).toBe(true);
    select.destroy();
    document.body.innerHTML = '';

    const explicit = mounted({ variant: 'baseline', popupSurface: 'expressive' });
    const explicitOwner = explicit as unknown as SelectMenuVariantOwner;
    explicitOwner.selectMenuVariant?.('filled');
    explicit.open();
    await wait(200);
    expect(menuFor(explicit).classList.contains('mtrl-menu--vertical')).toBe(true);
    expect(menuFor(explicit).classList.contains('mtrl-select__menu--baseline-surface')).toBe(false);
    explicitOwner.selectMenuVariant?.('baseline');
    expect(menuFor(explicit).classList.contains('mtrl-menu--vertical')).toBe(true);
    explicit.destroy();
  });
});
