// test/styles/search-elevation.test.ts
//
// The search bar and the search view container are Level 3 in the M3 search
// specs (md.comp.search-bar.container.elevation and
// md.comp.search-view.container.elevation both reference md.sys.elevation.level3),
// and Compose's SearchBarTokens.ContainerElevation and
// SearchViewTokens.ContainerElevation are ElevationTokens.Level3. The stylesheet
// painted no box-shadow on either, so the surfaces read as Level 0.
import { describe, test, expect, beforeAll } from 'bun:test';
import { compileString } from 'sass';

let css = '';

const rules = (selector: string): string[] => {
  const escaped = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return Array.from(css.matchAll(new RegExp(`(^|\\n)${escaped}\\s*\\{([^}]*)\\}`, 'g')), (m) => m[2]!);
};

const value = (selector: string, property: string): string | undefined =>
  rules(selector)
    .map((block) => block.match(new RegExp(`(?:^|;|\\n)\\s*${property}\\s*:\\s*([^;]+);`))?.[1]!.trim())
    .filter((v): v is string => v !== undefined)
    .pop();

beforeAll(() => {
  css = compileString(`@use 'components/search';`, { loadPaths: ['src/styles'], style: 'expanded' }).css.replace(/,\n/g, ', ');
});

describe('search stylesheet elevation', () => {
  test('the search bar container carries the level-3 shadow', () => {
    expect(value('.mtrl-search--bar .mtrl-search__container', 'box-shadow')).toBe(
      '0px 1px 3px rgba(0, 0, 0, 0.3), 0px 4px 8px 3px rgba(0, 0, 0, 0.15)',
    );
  });

  test('the search view results container carries the level-3 shadow', () => {
    expect(value('.mtrl-search__content', 'box-shadow')).toBe(
      '0px 1px 3px rgba(0, 0, 0, 0.3), 0px 4px 8px 3px rgba(0, 0, 0, 0.15)',
    );
  });
});
