import { beforeAll, describe, expect, test } from 'bun:test';
import { compileString } from 'sass';

// The dial and input modes' mode toggle, Cancel and OK are 48dp touch targets.
const root = '.mtrl-time-picker__actions';
let css: string;
const value = (selector: string, property: string) =>
  Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
    .filter(([, selectors]) => selectors.split(',').some(s => s.trim() === selector))
    .flatMap(([, , declarations]) => Array.from(declarations.matchAll(/([\w-]+):\s*([^;]+);/g)))
    .filter(([, name]) => name === property)
    .map(([, , result]) => result.replace(/\s+/g, ' ').trim()).pop();

beforeAll(() => {
  css = compileString("@use 'components/timepicker';", { loadPaths: ['src/styles'] }).css.replace(/\/\*[\s\S]*?\*\//g, '');
});

describe('time picker action targets', () => {
  for (const part of ['toggle-type', 'cancel', 'confirm']) {
    test(`${part} is at least a 48px target`, () => {
      const selector = `${root} .mtrl-time-picker__${part}`;
      expect(value(selector, 'min-width')).toBe('48px');
      expect(value(selector, 'min-height')).toBe('48px');
    });
  }

  test('the inline picker toggle gets no footer target rule', () => {
    const selector = '.mtrl-time-picker__inline .mtrl-time-picker__toggle-type';
    expect(value(selector, 'min-width')).toBeUndefined();
    expect(value(selector, 'min-height')).toBeUndefined();
  });
});
