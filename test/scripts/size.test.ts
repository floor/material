// test/scripts/size.test.ts
/**
 * The measurement script used to be able to skip a failed build and still
 * exit 0. A build failure or an unrelated code leak fails the command.
 */

import { describe, test, expect } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliCompressSync, constants } from 'node:zlib';
import {
  COMPONENTS,
  KNOWN_DEPS,
  KNOWN_DEFERRED_DEPS,
  SCENARIO_DEFS,
  TABLE_CLOSE,
  TABLE_OPEN,
  buildScenario,
  brotliBytes,
  leakFailures,
  missingMeasuredScenarios,
  renderSizesMarkdown,
  renderSizesTable,
  sizeGateFails,
} from '../../scripts/size';
import type { Result, ScenarioName } from '../../scripts/size';

describe('size gate', () => {
  test('measures each component and the shared scenarios', () => {
    expect(SCENARIO_DEFS.length).toBe(COMPONENTS.length + 5);
    expect(new Set(SCENARIO_DEFS.map(scenario => scenario.name)).size).toBe(SCENARIO_DEFS.length);
  });

  test('fails the command when a scenario fails to build', () => {
    expect(sizeGateFails({
      buildFailures: ['core'],
      treeShakeFailures: [],
    })).toBe(true);
  });

  test('fails the command when a component leaks into another bundle', () => {
    expect(sizeGateFails({
      buildFailures: [],
      treeShakeFailures: [{ scenario: 'badge', leaked: 'slider', marker: 'slider' }],
    })).toBe(true);
  });

  test('treats a dropped measurement as a missing scenario', () => {
    const measured = SCENARIO_DEFS
      .map((scenario) => scenario.name)
      .filter((name) => name !== 'core');
    expect(missingMeasuredScenarios(measured)).toEqual(['core']);
  });

  test('passes when every scenario built and tree-shook', () => {
    expect(sizeGateFails({
      buildFailures: [],
      treeShakeFailures: [],
    })).toBe(false);
  });

  test('names only real components as static dependencies', () => {
    const names = new Set(COMPONENTS.map((component) => component.name));
    for (const name of Object.keys(KNOWN_DEPS) as (keyof typeof KNOWN_DEPS)[]) {
      expect(names.has(name)).toBe(true);
      for (const dep of KNOWN_DEPS[name] ?? []) expect(names.has(dep)).toBe(true);
    }
  });

  test('names only real components as deferred dependencies', () => {
    const names = new Set(COMPONENTS.map((component) => component.name));
    for (const name of Object.keys(KNOWN_DEFERRED_DEPS) as (keyof typeof KNOWN_DEFERRED_DEPS)[]) {
      expect(names.has(name)).toBe(true);
      for (const dep of KNOWN_DEFERRED_DEPS[name] ?? []) expect(names.has(dep)).toBe(true);
    }
  });

  test('catches a leaked button marker in another scenario deferred chunk', async () => {
    const markers = new Map([['button', ['button__progress']], ['badge', ['badge']]] as const);
    const bundles = new Map([['badge', { initial: '', deferred: '..."button__progress"...' }]]);
    const failures = leakFailures(
      new Map([...bundles].map(([name, chunks]) => [name, chunks.initial])),
      new Map([...bundles].map(([name, chunks]) => [name, chunks.deferred])),
      markers,
      () => new Set(['badge'] as const),
      () => new Set(['badge'] as const),
    );
    expect(failures).toEqual([{ scenario: 'badge', leaked: 'button', marker: 'button__progress' }]);
  });

  test('a scenario that also imports button has button__progress in its deferred chunk', async () => {
    const scenario = SCENARIO_DEFS.find((entry) => entry.name === 'badge')!;
    const repoRoot = join(import.meta.dir, '../..');
    mkdirSync(join(repoRoot, 'tmp'), { recursive: true });
    const scratch = mkdtempSync(join(repoRoot, 'tmp', 'size-leak-'));
    try {
      const built = await buildScenario(repoRoot, { name: 'badge', imports: [...scenario.imports, 'createButton'] }, scratch);
      if (typeof built === 'string') throw new Error(built);
      const deferred = built.deferredTexts.join('\n');
      expect(deferred.includes('"button__progress"') || deferred.includes("'button__progress'")).toBe(true);
      expect(leakFailures(
        new Map([['badge', built.texts.join('\n')]]),
        new Map([['badge', deferred]]),
        new Map([['button', ['button__progress']], ['badge', ['badge']]] as const),
        () => new Set(['badge'] as const),
        () => new Set(['badge'] as const),
      )).toEqual([{ scenario: 'badge', leaked: 'button', marker: 'button__progress' }]);
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

  test('includes the opt-in segmented-button component in the size table and builds it', async () => {
    const scenario = SCENARIO_DEFS.find((entry) => entry.name === 'segmented-button');
    expect(scenario).toBeDefined();
    expect(COMPONENTS.some((component) => component.name === 'segmented-button')).toBe(true);
    const repoRoot = join(import.meta.dir, '../..');
    mkdirSync(join(repoRoot, 'tmp'), { recursive: true });
    const scratch = mkdtempSync(join(repoRoot, 'tmp', 'size-seg-'));
    try {
      const built = await buildScenario(repoRoot, scenario!, scratch);
      if (typeof built === 'string') throw new Error(built);
      expect(built.initialBytes.byteLength).toBeGreaterThan(0);
      const table = renderSizesTable([{
        name: 'segmented-button',
        minBytes: built.initialBytes.byteLength,
        gzBytes: built.initialBytes.byteLength,
        brBytes: built.initialBytes.byteLength,
        deferredGzBytes: 0,
        minKB: built.initialBytes.byteLength / 1024,
        gzKB: built.initialBytes.byteLength / 1024,
        deltaKB: 0,
      }]);
      expect(table).toContain('| segmented-button |');
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  });

});

describe('the published table (SIZES.md)', () => {
  // core at 2.9 KB gzipped, so every delta below is against it
  // brBytes feeds only the console's brotli column; the published table ignores it
  const row = (name: ScenarioName, minKB: number, gzKB: number, deferredGzBytes = 0): Result => ({
    name,
    minBytes: Math.round(minKB * 1024),
    gzBytes: Math.round(gzKB * 1024),
    brBytes: Math.round(gzKB * 1024 * 0.8),
    deferredGzBytes,
    minKB,
    gzKB,
    deltaKB: gzKB - 2.9,
  });

  const measured: readonly Result[] = [
    row('core', 6.4, 2.9),
    row('button', 24.1, 7.3, Math.round(6.2 * 1024)),
    row('divider', 8.9, 3.6),
    row('all', 300.0, 127.8),
    row('shapes', 4.0, 1.5),
  ];

  test('renders the kernel, every table scenario and no other, in order', () => {
    const names = [...renderSizesTable(measured).matchAll(/^\| ([A-Za-z][\w-]*) \|/gm)].map((match) => match[1]);
    expect(names).toEqual(['Component', 'core', 'button', 'divider', 'all']);
  });

  test('formats what the console table prints: KB, a signed delta, a deferred gzip', () => {
    const table = renderSizesTable(measured).split('\n');
    expect(table.find((line) => line.startsWith('| core |'))).toBe('| core | 6.4 KB | 2.9 KB | — |  |');
    expect(table.find((line) => line.startsWith('| button |'))).toBe('| button | 24.1 KB | 7.3 KB | +4.4 KB | +6.2 KB |');
  });

  test('the generated file carries the commit, the date and the markers', () => {
    const file = renderSizesMarkdown(measured, { commit: '0293ea8d', date: '2026-10-31' });
    expect(file).toContain('Measured at 0293ea8d on 2026-10-31.');
    const table = file.slice(file.indexOf(TABLE_OPEN), file.indexOf(TABLE_CLOSE));
    expect(table).toContain('| button |');
  });

});

describe('brotli measurement', () => {
  // The reported figure is the CDN one: quality 11, the setting
  // check-adapter-size.ts gates adapters on. The sample is varied enough that
  // a lower quality measurably disagrees, so the equality pins the setting.
  const SAMPLE = new TextEncoder().encode(
    Array.from({ length: 96 }, (_, i) => `export const hook${i} = (v) => v * ${i} + ${i % 7}; // ${'x'.repeat(i % 13)}\n`).join(''),
  );

  test('reports quality 11, not another quality', () => {
    expect(brotliBytes(SAMPLE)).toBe(
      brotliCompressSync(SAMPLE, { params: { [constants.BROTLI_PARAM_QUALITY]: 11 } }).length,
    );
    expect(brotliBytes(SAMPLE)).not.toBe(
      brotliCompressSync(SAMPLE, { params: { [constants.BROTLI_PARAM_QUALITY]: 1 } }).length,
    );
  });

  test('is deterministic and smaller than the minified input it measures', () => {
    expect(brotliBytes(SAMPLE)).toBe(brotliBytes(SAMPLE));
    expect(brotliBytes(SAMPLE)).toBeGreaterThan(0);
    expect(brotliBytes(SAMPLE)).toBeLessThan(SAMPLE.byteLength);
  });
});

describe('size measurement determinism', () => {
  // The bundler derives chunk names from the module paths it is given, so an
  // absolute entry in a fresh temporary directory (or a different checkout
  // path) moved the measured bytes by a few gzipped bytes run to run and
  // machine to machine (floor/material#131). Two identical trees at different
  // absolute roots must build identical bytes.
  const SOURCES: Record<string, string> = {
    'src/core/compose/index.ts': [
      'export const pipe = (a: number) => a + 1;',
      'export const createBase = (a: number) => a * 2;',
      'export const withElement = (a: number) => import("./scale.ts").then((m) => m.scale(a));',
      '',
    ].join('\n'),
    'src/core/compose/scale.ts': 'export const scale = (a: number) => a * 4;\n',
  };

  const project = async (root: string): Promise<void> => {
    for (const [path, source] of Object.entries(SOURCES)) {
      const file = join(root, path);
      mkdirSync(join(file, '..'), { recursive: true });
      await Bun.write(file, source);
    }
  };

  test('the same source builds identical bytes at two checkout paths', async () => {
    const roots = [mkdtempSync(join(tmpdir(), 'mtrl-size-one-')), mkdtempSync(join(tmpdir(), 'mtrl-size-two-'))];
    try {
      for (const root of roots) await project(root);
      const core = SCENARIO_DEFS.find((scenario) => scenario.name === 'core')!;
      const built = [];
      for (const root of roots) built.push(await buildScenario(root, core));

      for (const result of built) {
        if (typeof result === 'string') throw new Error(result);
      }
      const [one, two] = built as Exclude<(typeof built)[number], string>[];
      expect(one.initialBytes.length).toBeGreaterThan(0);
      expect([...two.initialBytes]).toEqual([...one.initialBytes]);
      expect([...two.deferredBytes]).toEqual([...one.deferredBytes]);
    } finally {
      for (const root of roots) rmSync(root, { recursive: true, force: true });
    }
  });

  test('repeated builds of one tree are byte-identical', async () => {
    const root = mkdtempSync(join(tmpdir(), 'mtrl-size-again-'));
    try {
      await project(root);
      const core = SCENARIO_DEFS.find((scenario) => scenario.name === 'core')!;
      const first = await buildScenario(root, core);
      const second = await buildScenario(root, core);
      if (typeof first === 'string') throw new Error(first);
      if (typeof second === 'string') throw new Error(second);
      expect([...second.initialBytes]).toEqual([...first.initialBytes]);
      expect([...second.deferredBytes]).toEqual([...first.deferredBytes]);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
