// test/styles/datepicker-modal-day.test.ts
//
// DatePickerModalTokens.DateContainerHeight is 40dp (conformance/compose-tokens-1.5.0.json).
// The modal day button was 48px tall, so its container and state layer measured 48px
// against the token's 40dp. The docked day button keeps its 48dp height.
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
  css = compileString(`@use 'components/datepicker';`, { loadPaths: ['src/styles'], style: 'expanded' }).css.replace(/,\n/g, ', ');
});

describe('datepicker modal day container', () => {
  test('the modal day container is 40dp tall', () => {
    expect(value('.mtrl-datepicker__day', 'height')).toBe('40px');
  });

  test('the modal day container is 40dp wide (DateContainerWidth)', () => {
    expect(value('.mtrl-datepicker__day', 'width')).toBe('40px');
  });

  test('the docked day container keeps 48dp height and full cell width', () => {
    expect(value('.mtrl-datepicker--docked .mtrl-datepicker__day', 'height')).toBe('48px');
    expect(value('.mtrl-datepicker--docked .mtrl-datepicker__day', 'width')).toBe('100%');
  });

  test('the full-screen variant has no day override, so it uses the 40dp modal container', () => {
    expect(value('.mtrl-datepicker--fullscreen .mtrl-datepicker__day', 'height')).toBeUndefined();
    expect(value('.mtrl-datepicker--fullscreen .mtrl-datepicker__day', 'width')).toBeUndefined();
  });
});
