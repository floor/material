// test/styles/chips-disabled-avatar.test.ts
//
// The disabled avatar of an input chip paints at opacity 0.38 (md.comp.input-chip.with-avatar
// .disabled.avatar.opacity, InputChipTokens.kt DisabledAvatarOpacity at the pinned tooling
// commit). The leading icon also carries the disabled leading colour, on-surface at 38%, so the
// two multiply to about 0.14. The avatar's own colour must not be translucent as well.
import { describe, test, expect, beforeAll } from 'bun:test';
import { compileString } from 'sass';

let css = '';

beforeAll(() => {
  css = compileString(`@use 'components/chips';`, { loadPaths: ['src/styles'], style: 'expanded' }).css;
});

type Rule = { selector: string; body: string };

const rules = (): Rule[] =>
  Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g), (m) => ({
    selector: m[1].replace(/\s+/g, ' ').trim(),
    body: m[2],
  }));

const declaration = (rule: Rule | undefined, property: string): string | undefined =>
  rule?.body.match(new RegExp(`(?:^|;|\\n)\\s*${property}\\s*:\\s*([^;]+);`))?.[1].trim();

describe('disabled input chip avatar', () => {
  test('the avatar icon is painted at 0.38 opacity and its colour is not translucent too', () => {
    const avatar = rules().find(
      (rule) => /--disabled\.\S+--avatar .\S+__leading-icon$/.test(rule.selector) && declaration(rule, 'opacity') !== undefined,
    );
    expect(declaration(avatar, 'opacity')).toBe('0.38');
    expect(declaration(avatar, '--mtrl-chip-leading-color')).toBe('var(--mtrl-sys-color-on-surface)');
  });
});
