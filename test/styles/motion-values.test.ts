// test/styles/motion-values.test.ts
import { describe, test, expect } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { compileString } from 'sass';

const STYLES_DIR = 'src/styles';
const compile = (source: string) =>
  compileString(source, { loadPaths: [STYLES_DIR], style: 'expanded' }).css;

const scssFiles = (dir: string): string[] => {
  const out: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) out.push(...scssFiles(full));
    else if (entry.name.endsWith('.scss')) out.push(full);
  }
  return out.sort();
};

const motionMapKeys = (): Set<string> => {
  const src = readFileSync(join(STYLES_DIR, 'abstract/_variables.scss'), 'utf8');
  const start = src.indexOf('$motion: (');
  expect(start).toBeGreaterThan(-1);
  // Find matching closing ');' for the $motion map
  let depth = 0;
  let end = -1;
  for (let i = src.indexOf('(', start); i < src.length; i++) {
    const ch = src[i];
    if (ch === '(') depth++;
    else if (ch === ')') {
      depth--;
      if (depth === 0) {
        end = i;
        break;
      }
    }
  }
  expect(end).toBeGreaterThan(start);
  const block = src.slice(start, end);
  return new Set(Array.from(block.matchAll(/^\s*['"]([^'"]+)['"]\s*:/gm), (m) => m[1]!));
};

describe('motion keys in src/styles', () => {
  test('every v.motion() and m.motion() key in src/styles exists in $motion', () => {
    const valid = motionMapKeys();
    expect(valid.size).toBeGreaterThan(20);

    const missing: string[] = [];
    for (const file of scssFiles(STYLES_DIR)) {
      const lines = readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, idx) => {
        const stripped = line.replace(/\/\/.*$/, '');
        for (const match of stripped.matchAll(/\b[vm]\.motion\(\s*['"]([^'"]+)['"]\s*\)/g)) {
          const key = match[1]!;
          if (key.includes('#{')) continue;
          if (!valid.has(key)) {
            missing.push(`${relative('.', file)}:${idx + 1}: ${key}`);
          }
        }
      });
    }

    expect(missing).toEqual([]);
  });

  test('extended-fab entrance animation emits easing-emphasized-decelerate', () => {
    const css = compile("@use 'components/extended-fab';");
    const match = css.match(/\.mtrl-extended-fab--animate-enter\s*\{([^}]*)\}/);
    expect(match?.[1]).toContain('animation: extended-fab-enter 0.3s cubic-bezier(0.05, 0.7, 0.1, 1) forwards;');
  });

  test('easing-standard-decelerate and aliases easing-appear, easing-expand emit cubic-bezier(0, 0, 0, 1)', () => {
    const css = compile(`
      @use 'abstract/variables' as v;
      .a { transition-timing-function: v.motion('easing-standard-decelerate'); }
      .b { transition-timing-function: v.motion('easing-appear'); }
      .c { transition-timing-function: v.motion('easing-expand'); }
    `);
    expect(css).toContain('.a {\n  transition-timing-function: cubic-bezier(0, 0, 0, 1);\n}');
    expect(css).toContain('.b {\n  transition-timing-function: cubic-bezier(0, 0, 0, 1);\n}');
    expect(css).toContain('.c {\n  transition-timing-function: cubic-bezier(0, 0, 0, 1);\n}');

    const fabCss = compile("@use 'components/extended-fab';");
    const match = fabCss.match(/\.mtrl-extended-fab:not\(\.mtrl-extended-fab--collapsed\)\s+\.mtrl-extended-fab__text\s*\{([^}]*)\}/);
    expect(match?.[1]).toContain('0.25s cubic-bezier(0, 0, 0, 1)');
    expect(match?.[1]).toContain('opacity 0.2s cubic-bezier(0, 0, 0, 1) 0.05s');
  });
});
