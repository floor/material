// test/styles/breakpoint-mixin.test.ts
import { describe, expect, test } from 'bun:test';
import { compileString } from 'sass';
import { paneWidthRules } from '../../src/core/layout/scaffold/pane-widths';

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

  test('utilities/visibility exposes a public $breakpoints map derived from abstract/variables', () => {
    const css = compile(`
      @use 'sass:map';
      @use 'utilities/visibility' as vis;
      .probe {
        --sm: #{map.get(vis.$breakpoints, 'sm')};
        --md: #{map.get(vis.$breakpoints, 'md')};
        --lg: #{map.get(vis.$breakpoints, 'lg')};
        --xl: #{map.get(vis.$breakpoints, 'xl')};
      }
    `);
    expect(css).toContain('--sm: 600px');
    expect(css).toContain('--md: 840px');
    expect(css).toContain('--lg: 1200px');
    expect(css).toContain('--xl: 1600px');
  });

  test('legacy-only $breakpoints override (xs/sm/md/lg/xl from next) normalizes M3 names with zero empty queries', () => {
    const css = compile(`
      @use 'abstract/variables' with (
        $breakpoints: (
          'xs': 0,
          'sm': 600px,
          'md': 960px,
          'lg': 1280px,
          'xl': 1920px
        )
      );
      @use 'abstract/mixins' as m;
      @use 'utilities/visibility' as vis;
      @use 'components/scaffold';
      .probe {
        @include m.breakpoint(expanded, $of: frame) {
          display: flex;
        }
        @include m.breakpoint-down('md') {
          display: none;
        }
      }
    `);
    expect(css).not.toMatch(/width\s*(?:<|>=)\s*\)/);
    expect(css).toContain('@container mtrl-scaffold-frame (width >= 960px)');
    expect(css).toContain('@media not (width >= 960px)');
    expect(css).toContain('@media (min-width: 1920px)');
  });

  test('M3-only $breakpoints override normalizes legacy aliases with zero empty queries', () => {
    const css = compile(`
      @use 'abstract/variables' with (
        $breakpoints: (
          'compact': 0,
          'medium': 600px,
          'expanded': 840px,
          'large': 1200px,
          'extra-large': 1600px
        )
      );
      @use 'utilities/visibility';
    `);
    expect(css).not.toMatch(/width\s*(?:<|>=)\s*\)/);
    expect(css).toContain('@media not (width >= 840px)');
    expect(css).toContain('@media (min-width: 1600px)');
  });

  test('$breakpoints override with missing, null, or empty values fails at compile time', () => {
    expect(() =>
      compile(`
        @use 'abstract/variables' with (
          $breakpoints: (
            'xs': 0,
            'sm': 600px
          )
        );
        .probe { content: ""; }
      `),
    ).toThrow(/Invalid \$breakpoints override/i);

    expect(() =>
      compile(`
        @use 'abstract/variables' with (
          $breakpoints: (
            'xs': 0,
            'sm': '',
            'md': 960px,
            'lg': 1280px,
            'xl': 1920px
          )
        );
        .probe { content: ""; }
      `),
    ).toThrow(/Invalid \$breakpoints override/i);

    expect(() =>
      compile(`
        @use 'abstract/variables' with (
          $breakpoints: (
            'xs': 0,
            'sm': null,
            'md': 960px,
            'lg': 1280px,
            'xl': 1920px
          )
        );
        .probe { content: ""; }
      `),
    ).toThrow(/Invalid \$breakpoints override/i);
  });
});
