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

const stripLineComment = (line: string): string => line.replace(/\/\/.*$/, '');

describe('motion keys in src/styles', () => {
  test('every v.motion, m.motion, m.spring, m.spring-duration, and f.get-motion-* key in src/styles exists in $motion', () => {
    const valid = motionMapKeys();
    expect(valid.size).toBeGreaterThan(20);

    const files = scssFiles(STYLES_DIR);
    const missing: string[] = [];
    const springTokens = new Set<string>();
    const springDurationTokens = new Set<string>();
    const groupButtonSprings = new Set<string>();
    let literalMotionCalls = 0;
    let springCalls = 0;
    let getMotionEasingCalls = 0;
    let getMotionDurationCalls = 0;

    // Pass 1: collect caller arguments for the two known interpolated helpers
    // and check direct m.spring / m.spring-duration / f.get-motion-* calls.
    for (const file of files) {
      const rel = relative('.', file);
      const lines = readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, idx) => {
        const code = stripLineComment(line);
        const loc = `${rel}:${idx + 1}`;

        for (const match of code.matchAll(/\bm\.spring\(\s*[^,]+,\s*([^,)]+)\s*(?:,|\))/g)) {
          const raw = match[1]!.trim();
          const token = /^['"]?([a-z0-9-]+)['"]?$/.exec(raw)?.[1];
          springCalls++;
          if (!token) {
            missing.push(`${loc}: unresolved m.spring token: ${raw}`);
            continue;
          }
          springTokens.add(token);
          for (const suffix of ['duration', 'easing']) {
            const key = `spring-${token}-${suffix}`;
            if (!valid.has(key)) missing.push(`${loc}: m.spring(${token}) -> ${key}`);
          }
        }

        for (const match of code.matchAll(/\bm\.spring-duration\(\s*([^)]+)\)/g)) {
          const raw = match[1]!.trim();
          const token = /^['"]?([a-z0-9-]+)['"]?$/.exec(raw)?.[1];
          if (!token) {
            missing.push(`${loc}: unresolved m.spring-duration token: ${raw}`);
            continue;
          }
          springDurationTokens.add(token);
          const key = `spring-${token}-duration`;
          if (!valid.has(key)) missing.push(`${loc}: m.spring-duration(${token}) -> ${key}`);
        }

        for (const match of code.matchAll(/\bf\.get-motion-easing\(\s*([^)]+)\)/g)) {
          const raw = match[1]!.trim();
          const name = /^['"]([^'"]+)['"]$/.exec(raw)?.[1];
          getMotionEasingCalls++;
          if (!name || name.includes('#{')) {
            missing.push(`${loc}: unresolved f.get-motion-easing argument: ${raw}`);
            continue;
          }
          const key = `easing-${name}`;
          if (!valid.has(key)) missing.push(`${loc}: f.get-motion-easing(${name}) -> ${key}`);
        }

        for (const match of code.matchAll(/\bf\.get-motion-duration\(\s*([^)]+)\)/g)) {
          const raw = match[1]!.trim();
          const name = /^['"]([^'"]+)['"]$/.exec(raw)?.[1];
          getMotionDurationCalls++;
          if (!name || name.includes('#{')) {
            missing.push(`${loc}: unresolved f.get-motion-duration argument: ${raw}`);
            continue;
          }
          const key = `duration-${name}`;
          if (!valid.has(key)) missing.push(`${loc}: f.get-motion-duration(${name}) -> ${key}`);
        }

        if (rel === 'src/styles/components/_button-group.scss') {
          for (const match of code.matchAll(/\bgroup-button-transition\(\s*['"]([^'"]+)['"]\s*\)/g)) {
            groupButtonSprings.add(match[1]!);
          }
        }
      });
    }

    expect(springCalls).toBeGreaterThan(0);
    expect(springDurationTokens.size).toBeGreaterThan(0);
    expect(getMotionEasingCalls).toBeGreaterThan(0);
    expect(getMotionDurationCalls).toBeGreaterThan(0);
    expect(groupButtonSprings.size).toBeGreaterThan(0);

    // Pass 2: check every v.motion(...) and m.motion(...) call.
    // Known interpolated templates are resolved from their Pass-1 call sites;
    // any other interpolated or non-literal call fails explicitly.
    for (const file of files) {
      const rel = relative('.', file);
      const lines = readFileSync(file, 'utf8').split('\n');
      lines.forEach((line, idx) => {
        const code = stripLineComment(line);
        const loc = `${rel}:${idx + 1}`;

        for (const match of code.matchAll(/\b[vm]\.motion\(\s*([^)]+)\)/g)) {
          const rawArg = match[1]!.trim();
          const quoted = /^['"]([^'"]+)['"]$/.exec(rawArg);
          if (!quoted) {
            missing.push(`${loc}: unresolved v.motion/m.motion argument: ${rawArg}`);
            continue;
          }
          const key = quoted[1]!;
          if (!key.includes('#{')) {
            literalMotionCalls++;
            if (!valid.has(key)) missing.push(`${loc}: ${key}`);
            continue;
          }

          if (rel === 'src/styles/abstract/_mixins.scss' && (key === 'spring-#{$token}-duration' || key === 'spring-#{$token}-easing')) {
            const suffix = key.endsWith('-duration') ? 'duration' : 'easing';
            const callers = suffix === 'duration' ? new Set([...springTokens, ...springDurationTokens]) : springTokens;
            for (const token of callers) {
              const resolved = `spring-${token}-${suffix}`;
              if (!valid.has(resolved)) missing.push(`${loc}: ${key} (${token}) -> ${resolved}`);
            }
            continue;
          }

          if (rel === 'src/styles/components/_button-group.scss' && (key === '#{$radius-spring}-duration' || key === '#{$radius-spring}-easing')) {
            const suffix = key.endsWith('-duration') ? 'duration' : 'easing';
            for (const prefix of groupButtonSprings) {
              const resolved = `${prefix}-${suffix}`;
              if (!valid.has(resolved)) missing.push(`${loc}: ${key} (${prefix}) -> ${resolved}`);
            }
            continue;
          }

          missing.push(`${loc}: unknown interpolated motion key: ${key}`);
        }
      });
    }

    expect(literalMotionCalls).toBeGreaterThan(0);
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
    expect(match?.[1]).toContain('opacity var(--mtrl-extended-fab-label-opacity-motion, 0.2s cubic-bezier(0, 0, 0, 1) 0.05s)');
  });
});
