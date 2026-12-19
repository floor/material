// test/styles/radios.test.ts
import { beforeAll, expect, test } from 'bun:test';
import { compileString } from 'sass';

let css: string;

const pressed = (checked: boolean) =>
  `.mtrl-radios__item .mtrl-radios__input:not(:disabled)${checked ? ':checked' : ''} ~ .mtrl-radios__label:active .mtrl-radios__ripple`;

const background = (selector: string): string | undefined =>
  Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
    .filter(([, selectors]) => selectors!.split(',').some((s) => s.trim() === selector))
    .map(([, , block]) => block!.match(/background-color:\s*([^;]+);/)?.[1].trim())
    .filter((v): v is string => v !== undefined)
    .pop();

beforeAll(() => {
  css = compileString("@use 'components/radios';", { loadPaths: ['src/styles'] }).css;
});

test('the unselected pressed state layer is primary at 10%', () => {
  expect(background(pressed(false))).toBe('color-mix(in srgb, var(--mtrl-sys-color-primary) 10%, transparent)');
});

test('the selected pressed state layer stays on-surface at 10%', () => {
  expect(background(pressed(true))).toBe('color-mix(in srgb, var(--mtrl-sys-color-on-surface) 10%, transparent)');
});
