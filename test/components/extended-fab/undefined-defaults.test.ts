// test/components/extended-fab/undefined-defaults.test.ts
//
// A spread options object passes variant and width as keys whose values are
// undefined. The merge copies that undefined over "primary-container" and
// "fixed", and both classes are added only for a truthy value, so the button
// loses its default colour class and its width class. keepDefaults restores
// those keys after the same merge as before. The user config is not rebuilt,
// so a prototype getter, a non-enumerable class, and a symbol still arrive,
// and null and false stay as given.
import { installGlobals } from '../../dom-globals';
import { afterAll, expect, test, beforeEach, afterEach } from 'bun:test';
import { JSDOM } from 'jsdom';
import { clearGlobalDefaults, setComponentDefaults } from '../../../src/core/config/global';
import createExtendedFab from '../../../src/components/extended-fab';
import { createBaseConfig } from '../../../src/components/extended-fab/config';

const dom = new JSDOM('<!doctype html><body></body>', { pretendToBeVisual: true });
const globals = {
  window: dom.window,
  document: dom.window.document,
  HTMLElement: dom.window.HTMLElement,
  HTMLButtonElement: dom.window.HTMLButtonElement,
  Element: dom.window.Element,
  Node: dom.window.Node,
  Event: dom.window.Event,
  CustomEvent: dom.window.CustomEvent,
  MouseEvent: dom.window.MouseEvent,
  KeyboardEvent: dom.window.KeyboardEvent,
  requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
  cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
};

let restoreDOM: (() => void) | undefined;
beforeEach(() => {
  restoreDOM = installGlobals(globals);
});
afterEach(() => restoreDOM?.());
afterAll(() => dom.window.close());


test('a spread that leaves variant and width undefined keeps the default class and width', () => {
  const options: { variant?: string; width?: string } = {};
  const fab = createExtendedFab({ text: 'Create', variant: options.variant, width: options.width });
  expect(fab.element.classList.contains('mtrl-extended-fab--primary-container')).toBe(true);
  expect(fab.element.classList.contains('mtrl-extended-fab--fixed')).toBe(true);
  fab.destroy();
});

test('undefined options use defined global defaults before built-in defaults', () => {
  (setComponentDefaults as (name: string, config: object) => void)('extended-fab', { variant: 'tertiary', width: undefined, ariaLabel: 'Create item' });
  try {
    const fab = createExtendedFab({ text: 'Create', variant: undefined, width: undefined, ariaLabel: undefined });
    try {
      expect(fab.element.classList.contains('mtrl-extended-fab--tertiary')).toBe(true);
      expect(fab.element.classList.contains('mtrl-extended-fab--fixed')).toBe(true);
      expect(fab.element.getAttribute('aria-label')).toBe('Create item');
    } finally {
      fab.destroy();
    }
  } finally {
    clearGlobalDefaults();
  }
});

test('an explicit variant and width still replace the defaults', () => {
  const fab = createExtendedFab({ text: 'Create', variant: 'tertiary', width: 'fluid' });
  expect(fab.element.classList.contains('mtrl-extended-fab--tertiary')).toBe(true);
  expect(fab.element.classList.contains('mtrl-extended-fab--fluid')).toBe(true);
  expect(fab.element.classList.contains('mtrl-extended-fab--primary-container')).toBe(false);
  expect(fab.element.classList.contains('mtrl-extended-fab--fixed')).toBe(false);
  fab.destroy();
});

test('a className given by a prototype getter still renders', () => {
  const proto = {};
  Object.defineProperty(proto, 'className', { get: () => 'from-proto' });
  const given = Object.assign(Object.create(proto), { text: 'Create' });
  const fab = createExtendedFab(given);
  expect(fab.element.classList.contains('from-proto')).toBe(true);
  fab.destroy();
});

test('an own non-enumerable class still renders', () => {
  const given = { text: 'Create' };
  Object.defineProperty(given, 'class', { value: 'from-own', enumerable: false });
  const fab = createExtendedFab(given);
  expect(fab.element.classList.contains('from-own')).toBe(true);
  fab.destroy();
});

test('an enumerable symbol key is kept, and null and false stay as given', () => {
  const mark = Symbol('mark');
  const merged = createBaseConfig({ text: 'Create', variant: null as unknown as string, ripple: false, [mark]: 'kept' });
  expect(Reflect.get(merged, mark)).toBe('kept');
  expect(merged.variant).toBe(null);
  expect(merged.ripple).toBe(false);
});
