// test/components/tooltip/undefined-variant.test.ts
//
// A spread options object passes variant as a key whose value is undefined.
// The merge copies that undefined over "default", and the class is
// interpolated, so the element is `mtrl-tooltip--undefined` and misses the
// default variant's 40px min-width. keepDefaults restores that key after the
// same merge as before. The user config is not rebuilt, so a prototype
// getter, a non-enumerable class, and a symbol still arrive, and null and
// false stay as given.
import { installGlobals } from '../../dom-globals';
import { afterAll, expect, test, beforeEach, afterEach } from 'bun:test';
import { JSDOM } from 'jsdom';
import { clearGlobalDefaults, setComponentDefaults } from '../../../src/core/config/global';
import createTooltip from '../../../src/components/tooltip';
import { createBaseConfig } from '../../../src/components/tooltip/config';

const dom = new JSDOM('<!DOCTYPE html><html><body></body></html>', { url: 'http://localhost/', pretendToBeVisual: true });
const globals = {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  HTMLButtonElement: dom.window.HTMLButtonElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  MouseEvent: dom.window.MouseEvent,
  FocusEvent: dom.window.FocusEvent,
  KeyboardEvent: dom.window.KeyboardEvent,
  CustomEvent: dom.window.CustomEvent,
  MutationObserver: dom.window.MutationObserver,
  getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
  requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
  cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
};

let restoreDOM: (() => void) | undefined;
beforeEach(() => {
  restoreDOM = installGlobals(globals);
});
afterEach(() => restoreDOM?.());
afterAll(() => dom.window.close());


const target = dom.window.document.createElement('button');
target.textContent = 'Save';
dom.window.document.body.append(target);

test('a spread that leaves variant undefined keeps the default class', () => {
  const options: { variant?: string } = {};
  const tooltip = createTooltip({ text: 'Save', target, variant: options.variant });
  expect(tooltip.element.classList.contains('mtrl-tooltip--default')).toBe(true);
  expect(tooltip.element.className.includes('undefined')).toBe(false);
  tooltip.destroy();
});

test('an undefined variant uses the global default', () => {
  (setComponentDefaults as (name: string, config: object) => void)('tooltip', { variant: 'rich' });
  try {
    const tooltip = createTooltip({ text: 'Save', target, variant: undefined });
    try {
      expect(tooltip.element.classList.contains('mtrl-tooltip--rich')).toBe(true);
      expect(tooltip.element.classList.contains('mtrl-tooltip--default')).toBe(false);
    } finally {
      tooltip.destroy();
    }
  } finally {
    clearGlobalDefaults();
  }
});

test('an explicit variant still replaces the default', () => {
  const tooltip = createTooltip({ text: 'Save', target, variant: 'rich' });
  expect(tooltip.element.classList.contains('mtrl-tooltip--rich')).toBe(true);
  expect(tooltip.element.classList.contains('mtrl-tooltip--default')).toBe(false);
  tooltip.destroy();
});

test('a className given by a prototype getter still renders', () => {
  const proto = {};
  Object.defineProperty(proto, 'className', { get: () => 'from-proto' });
  const given = Object.assign(Object.create(proto), { text: 'Save', target });
  const tooltip = createTooltip(given);
  expect(tooltip.element.classList.contains('from-proto')).toBe(true);
  tooltip.destroy();
});

test('an own non-enumerable class still renders', () => {
  const given = { text: 'Save', target };
  Object.defineProperty(given, 'class', { value: 'from-own', enumerable: false });
  const tooltip = createTooltip(given);
  expect(tooltip.element.classList.contains('from-own')).toBe(true);
  tooltip.destroy();
});

test('an enumerable symbol key is kept, and null and false stay as given', () => {
  const mark = Symbol('mark');
  const config = { text: 'Save', target, variant: null as unknown as string, showOnHover: false, [mark]: 'kept' };
  const merged = createBaseConfig(config);
  expect(Reflect.get(merged, mark)).toBe('kept');
  expect(merged.variant).toBe(null);
  expect(merged.showOnHover).toBe(false);
});
