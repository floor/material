// test/styles/breakpoint-mixin.test.ts
import { describe, expect, test } from 'bun:test';
import { compileString } from 'sass';
import { paneWidthRules } from '../../src/components/scaffold/pane-widths';

const compile = (scss: string) =>
  compileString(scss, { loadPaths: ['src/styles'], style: 'expanded' }).css;

const M3_NAMES = ['compact', 'medium', 'expanded', 'large', 'extra-large'] as const;
const LEGACY_ALIASES = ['xs', 'sm', 'md', 'lg', 'xl'] as const;

// Read the live keys and values directly from $breakpoints so the test never
// copies width literals.
const readBreakpoints = (): Map<string, string> => {
  const css = compile(`
@use 'abstract/variables' as v;
@each $k, $val in v.$breakpoints {
  .bp-#{$k} { --w: #{$val}; }
}
`);
  return new Map(
    Array.from(css.matchAll(/\.bp-([a-z-]+)\s*\{\s*--w:\s*([^;]+);/g), (m) => [m[1]!, m[2]!.trim()]),
  );
};

describe('m.breakpoint mixin', () => {
  const map = readBreakpoints();

  test('default form ($of: pane) writes named @container mtrl-scaffold-pane for every M3 name', () => {
    for (const name of M3_NAMES) {
      const rawWidth = map.get(name);
      expect(rawWidth).toBeDefined();
      const expected = rawWidth === '0' ? '0px' : rawWidth;
      const css = compile(`
@use 'abstract/mixins' as m;
.box {
  @include m.breakpoint(${name}) {
    display: grid;
  }
}
`);
      expect(css).toContain(`@container mtrl-scaffold-pane (width >= ${expected})`);
      expect(css).not.toContain('@media');
    }
  });

  test('$of: frame, panes, and custom container name emit named @container queries', () => {
    const medium = map.get('medium')!;
    const frameCss = compile(`@use 'abstract/mixins' as m; .a { @include m.breakpoint(medium, $of: frame) { display: flex; } }`);
    const panesCss = compile(`@use 'abstract/mixins' as m; .a { @include m.breakpoint(medium, $of: panes) { display: flex; } }`);
    const customCss = compile(`@use 'abstract/mixins' as m; .a { @include m.breakpoint(medium, $of: app-card) { display: flex; } }`);
    expect(frameCss).toContain(`@container mtrl-scaffold-frame (width >= ${medium})`);
    expect(panesCss).toContain(`@container mtrl-scaffold-panes (width >= ${medium})`);
    expect(customCss).toContain(`@container app-card (width >= ${medium})`);
  });

  test('$of: viewport writes @media (width >= <width>) for both M3 names and legacy aliases', () => {
    for (const [name, rawWidth] of map.entries()) {
      const expected = rawWidth === '0' ? '0px' : rawWidth;
      const css = compile(`
@use 'abstract/mixins' as m;
.box {
  @include m.breakpoint(${name}, $of: viewport) {
    display: grid;
  }
}
`);
      expect(css).toContain(`@media (width >= ${expected})`);
      expect(css).not.toContain('@container');
    }
  });

  test('rejects legacy aliases (xs..xl) in container queries (viewport-only)', () => {
    for (const alias of LEGACY_ALIASES) {
      expect(() =>
        compile(`
@use 'abstract/mixins' as m;
.box { @include m.breakpoint(${alias}) { display: grid; } }
`),
      ).toThrow(/viewport-only/);
    }
  });

  test('rejects unnamed $of: container or null', () => {
    expect(() =>
      compile(`@use 'abstract/mixins' as m; .box { @include m.breakpoint(medium, $of: container) { display: grid; } }`),
    ).toThrow(/requires a named container/);
    expect(() =>
      compile(`@use 'abstract/mixins' as m; .box { @include m.breakpoint(medium, $of: null) { display: grid; } }`),
    ).toThrow(/requires a named container/);
  });

  test('unknown breakpoint fails to compile', () => {
    expect(() =>
      compile(`@use 'abstract/mixins' as m; .box { @include m.breakpoint(does-not-exist, $of: viewport) { color: red; } }`),
    ).toThrow(/Unknown breakpoint 'does-not-exist'/);
  });
});

describe('scaffold named containers and named queries', () => {
  test('declares named frame, pane area, and pane inline-size containers with zero unnamed @container rules', () => {
    const css = compile(`@use 'components/scaffold';`);
    expect(css).toMatch(/\.mtrl-scaffold\s*\{[^}]*container-name:\s*mtrl-scaffold-frame;/s);
    expect(css).toMatch(
      /\.mtrl-scaffold__panes\s*\{[^}]*container-type:\s*inline-size;[^}]*container-name:\s*mtrl-scaffold-panes;/s,
    );
    expect(css).toMatch(
      /\.mtrl-scaffold__pane\s*\{[^}]*container-type:\s*inline-size;[^}]*container-name:\s*mtrl-scaffold-pane;/s,
    );
    expect(css).not.toMatch(/@container\s*\(/);
  });

  test('follows the configured $prefix for all three container names and m.breakpoint() default', () => {
    const css = compile(`
@use 'abstract/base' with ($prefix: 'm');
@use 'abstract/mixins' as m;
@use 'components/scaffold';
.box { @include m.breakpoint(medium) { display: grid; } }
`);
    expect(css).toMatch(/\.m-scaffold\s*\{[^}]*container-name:\s*m-scaffold-frame;/s);
    expect(css).toMatch(
      /\.m-scaffold__panes\s*\{[^}]*container-type:\s*inline-size;[^}]*container-name:\s*m-scaffold-panes;/s,
    );
    expect(css).toMatch(
      /\.m-scaffold__pane\s*\{[^}]*container-type:\s*inline-size;[^}]*container-name:\s*m-scaffold-pane;/s,
    );
    expect(css).toContain('@container m-scaffold-pane (width >= 600px)');
    expect(css).not.toMatch(/@container\s*\(/);
  });

  test('paneWidthRules names every generated @container query (frame and panes)', () => {
    const rules = paneWidthRules({ min: 760, fixed: 300 });
    expect(rules).not.toMatch(/@container\s*\(/);
    expect(rules).toContain('@container mtrl-scaffold-frame (width>=760px)');
    expect(rules).toContain('@container mtrl-scaffold-panes (width>=644px)');
  });

  test('abstract/variables keeps M3 layout tokens public and does not expose $legacy-breakpoints', () => {
    const css = compile(`
      @use 'abstract/variables' as v;
      .probe {
        --margin-compact: #{v.layout-margin('compact')};
        --margin-medium: #{v.layout-margin('medium')};
        --spacer: #{v.$pane-spacer};
        --fixed-expanded: #{v.pane-fixed-width('expanded')};
        --fixed-large: #{v.pane-fixed-width('large')};
      }
    `);
    expect(css).toContain('--margin-compact: 16px');
    expect(css).toContain('--margin-medium: 24px');
    expect(css).toContain('--spacer: 24px');
    expect(css).toContain('--fixed-expanded: 360px');
    expect(css).toContain('--fixed-large: 412px');

    expect(() =>
      compile(`
        @use 'abstract/variables' as v with ($legacy-breakpoints: ('sm'));
        .probe { content: ""; }
      `),
    ).toThrow(/was not declared with !default|not defined/i);
  });
});
