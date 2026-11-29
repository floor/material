import { beforeAll, describe, expect, test } from 'bun:test';
import { compileString } from 'sass';

// A press moves a selected pill toward the pressed inner corner of its size:
// 16→4, 20→4, 28→4, 48→12 and 68→16 (half the container height, down to the
// pressed corner). Specs read 2026-11-29:
// https://m3.material.io/components/button-groups/specs
// Every one of those travels stays above zero on both springs. The fast
// spring still swings the xl corner several dp past 16, so the press keeps
// the gentler default spatial spring.
const TRAVELS = [
  { from: 16, to: 4 },
  { from: 20, to: 4 },
  { from: 28, to: 4 },
  { from: 48, to: 12 },
  { from: 68, to: 16 },
];

let css: string;
const value = (selector: string, property: string) =>
  Array.from(css.matchAll(/([^{}]+)\{([^{}]*)\}/g))
    .filter(([, selectors]) => selectors.split(',').some(s => s.trim() === selector))
    .flatMap(([, , declarations]) => Array.from(declarations.matchAll(/([\w-]+):\s*([^;]+);/g)))
    .filter(([, name]) => name === property)
    .map(([, , result]) => result.trim()).pop();

/** The timing of one property in a transition list: [duration, easing] */
const timing = (transition: string, property: string) => {
  const parts = transition.split(/,\s*(?=[a-z-]+\s+\d)/);
  const part = parts.find(p => p.trim().startsWith(`${property} `));
  if (!part) throw new Error(`no ${property} in ${transition}`);
  const [, duration, easing] = part.trim().match(/^[a-z-]+\s+(\S+)\s+(.+)$/)!;
  return { duration, easing };
};

const overshoot = (easing: string) =>
  Math.max(...Array.from(easing.matchAll(/-?\d*\.?\d+/g)).map(([n]) => Number(n))) - 1;

beforeAll(() => {
  css = compileString("@use 'components/button-group';", { loadPaths: ['src/styles'] }).css.replace(/\/\*[\s\S]*?\*\//g, '');
});

describe('button group press motion', () => {
  for (const child of ['.mtrl-button', '.mtrl-icon-button']) {
    test(`${child}: the press takes a spring that cannot drive the corner below zero`, () => {
      const pressed = timing(value(`.mtrl-button-group > ${child}:active`, 'transition')!, 'border-radius');
      expect(pressed.duration).toBe('450ms');
      for (const travel of TRAVELS) {
        expect(overshoot(pressed.easing) * (travel.from - travel.to)).toBeLessThan(travel.to);
      }
      expect(overshoot(pressed.easing) * (68 - 16)).toBeLessThan(1);
    });

    test(`${child}: release and selection keep the fast spatial spring, and every other timing is unchanged`, () => {
      const rest = value(`.mtrl-button-group > ${child}`, 'transition')!;
      const pressed = value(`.mtrl-button-group > ${child}:active`, 'transition')!;
      const radius = timing(rest, 'border-radius');
      expect(radius.duration).toBe('425ms');
      for (const travel of TRAVELS) {
        expect(overshoot(radius.easing) * (travel.from - travel.to)).toBeLessThan(travel.to);
      }
      // the fast spring stays above zero, and still swings an xl corner by more than 1dp
      expect(overshoot(radius.easing) * (68 - 16)).toBeGreaterThan(1);
      for (const property of ['background-color', 'color', 'box-shadow', 'border-color', 'width', 'padding', 'gap']) {
        expect(timing(pressed, property)).toEqual(timing(rest, property));
      }
    });
  }
});
