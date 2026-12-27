import { expect, test } from 'bun:test';
import { readReduction, untilReduced } from '../../src/core/motion/preference';

function media(initial = false, changeOnSubscribe = false) {
  let matches = initial;
  const listeners = new Set<() => void>();
  let removes = 0;
  const view = {
    matchMedia(query: string) {
      expect(query).toBe('(prefers-reduced-motion: reduce)');
      return {
        get matches() { return matches; },
        addEventListener(type: string, callback: () => void) {
          expect(type).toBe('change');
          listeners.add(callback);
          if (changeOnSubscribe) matches = true;
        },
        removeEventListener(type: string, callback: () => void) {
          expect(type).toBe('change');
          removes++;
          listeners.delete(callback);
        },
      };
    },
  } as unknown as Window;
  return { view, listeners, removed: () => removes, set(value: boolean) {
    matches = value;
    for (const listener of [...listeners]) listener();
  } };
}

test('reads track the owning window without a cache or an ambient listener', () => {
  const parent = media(), child = media(true);
  expect(readReduction(parent.view)).toBe(false);
  expect(readReduction(child.view)).toBe(true);
  child.set(false);
  expect(readReduction(child.view)).toBe(false);
  expect(parent.listeners.size + child.listeners.size).toBe(0);
});

test('a change while subscribing finishes synchronously and disposal is idempotent', () => {
  const screen = media(false, true);
  let count = 0;
  const stop = untilReduced(screen.view, () => { count++; });
  expect(count).toBe(1);
  expect(screen.listeners.size).toBe(0);
  stop();
  stop();
  expect(screen.removed()).toBe(1);
});

test('a replaced phase cannot finish from an already queued notification', () => {
  const screen = media();
  const calls: string[] = [];
  const cancel = untilReduced(screen.view, () => calls.push('old'));
  const [late] = screen.listeners;
  cancel();
  const dispose = untilReduced(screen.view, () => {
    expect(screen.listeners.size).toBe(0);
    calls.push('current');
    screen.set(true);
  });
  screen.set(false);
  screen.set(true);
  late();
  dispose();
  expect(calls).toEqual(['current']);
  expect(screen.removed()).toBe(2);
});

test('missing media queries leave completion with the animation', () => {
  const view = {} as Window;
  expect(readReduction(view)).toBe(false);
  const stop = untilReduced(view, () => { throw new Error('unexpected reduction'); });
  stop();
});
