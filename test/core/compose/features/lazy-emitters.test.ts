import { expect, mock, test } from 'bun:test';
import type { BaseComponent } from '../../../../src/core/compose/component';
import { withEvents } from '../../../../src/core/compose/features/events';
import { withLifecycle } from '../../../../src/core/compose/features/lifecycle';

const compose = () => withLifecycle()(withEvents()({} as BaseComponent));

// Observe actual storage synchronously. A silent emit after destroy alone
// cannot distinguish releasing the listeners from just blocking dispatch.
function observeMaps(run: () => void) {
  const maps: Map<unknown, unknown>[] = [];
  const Original = globalThis.Map;
  class ObservedMap<K, V> extends Original<K, V> {
    constructor(entries?: Iterable<readonly [K, V]> | null) {
      super(entries);
      maps.push(this);
    }
  }
  globalThis.Map = ObservedMap as typeof Map;
  try {
    run();
    return maps;
  } finally {
    globalThis.Map = Original;
  }
}

test('idle use and subscriptions after destroy allocate no listener maps', () => {
  const maps = observeMaps(() => {
    const component = compose();
    const handler = () => {};
    component.emit('change').off('change', handler);
    component.lifecycle.mount();
    component.lifecycle.unmount();
    component.lifecycle.destroy();
    component.on('change', handler).emit('change');
    component.lifecycle.onMount(handler)();
    component.lifecycle.onUnmount(handler)();
  });
  expect(maps).toHaveLength(0);
});

test('each channel allocates once on subscription and destroy releases both sets of listeners', () => {
  const component = compose();
  const handler = mock(() => {});
  const events = observeMaps(() => component.on('mount', handler).on('change', handler));
  const lifecycle = observeMaps(() => {
    component.lifecycle.onUnmount(handler);
    component.lifecycle.onMount(handler);
  });
  expect(events).toHaveLength(1);
  expect(lifecycle).toHaveLength(1);
  expect(events[0].get('change')).toContain(handler);
  expect(lifecycle[0].get('unmount')).toContain(handler);
  component.lifecycle.destroy();
  expect(events[0].size).toBe(0);
  component.on('change', handler).emit('change');
  expect(events[0].size).toBe(0);
  expect(lifecycle[0].size).toBe(0);
  expect(handler).not.toHaveBeenCalled();
});

test('listeners run in order from a snapshot even when one removes and adds listeners', () => {
  const component = compose();
  const calls: string[] = [];
  const second = () => calls.push('second');
  component.on('event', () => {
    calls.push('first');
    component.off('event', second).on('event', () => calls.push('late'));
  }).on('event', second);
  component.emit('event');
  expect(calls).toEqual(['first', 'second']);
  component.emit('event');
  expect(calls).toEqual(['first', 'second', 'first', 'late']);
});

test('duplicate subscriptions each get one argument and a single off removes both', () => {
  const component = compose();
  const handler = mock((...args: unknown[]) => args);
  component.on('event', handler).on('event', handler);
  component.emit('event').emit('event', 42);
  component.off('event', handler).emit('event', 0);
  expect(handler.mock.calls).toEqual([[undefined], [undefined], [42], [42]]);
});

test('dispatch reports each thrown error and continues with the next listener', () => {
  const component = compose();
  const error = new Error('test');
  const fail = () => { throw error; };
  const last = mock(() => {});
  const log = mock((...args: unknown[]) => args);
  const original = console.error;
  try {
    console.error = log;
    component.on('change', fail).on('change', fail).on('change', last).emit('change');
  } finally {
    console.error = original;
  }
  const report = ['A listener for "change" threw:', error];
  expect(log.mock.calls).toEqual([report, report]);
  expect(last).toHaveBeenCalledTimes(1);
});

test('chaining and own keys stay stable across subscription and destruction', () => {
  const component = compose();
  const keys = ['resources', 'on', 'off', 'emit', 'lifecycle'];
  expect(Reflect.ownKeys(component)).toEqual(keys);
  const handler = () => {};
  expect(component.on('event', handler)).toBe(component);
  expect(component.emit('event')).toBe(component);
  expect(component.off('event', handler)).toBe(component);
  expect(Reflect.ownKeys(component)).toEqual(keys);
  component.lifecycle.destroy();
  expect(component.on('event', handler)).toBe(component);
  expect(Reflect.ownKeys(component)).toEqual(keys);
});

test('mount and unmount support removal, run once and forget both sets on unmount', () => {
  const { lifecycle } = compose();
  const calls: string[] = [];
  const removed = () => calls.push('removed');
  lifecycle.onMount(removed)();
  lifecycle.onUnmount(removed)();
  lifecycle.onMount(() => calls.push('mount'));
  lifecycle.onUnmount(() => calls.push('unmount'));
  lifecycle.mount();
  expect(calls).toEqual(['mount']);
  lifecycle.unmount();
  lifecycle.mount();
  lifecycle.unmount();
  lifecycle.destroy();
  lifecycle.onMount(removed)();
  lifecycle.onUnmount(removed)();
  lifecycle.mount();
  lifecycle.unmount();
  expect(calls).toEqual(['mount', 'unmount']);
});

test('component and lifecycle events with the same names keep their own listeners and arity', () => {
  const component = compose();
  const componentCalls = mock((...args: unknown[]) => args);
  const lifecycleCalls = mock((...args: unknown[]) => args);
  component.on('mount', componentCalls).on('unmount', componentCalls);
  component.lifecycle.onMount(lifecycleCalls);
  component.lifecycle.onUnmount(lifecycleCalls);
  component.lifecycle.mount();
  component.lifecycle.unmount();
  expect(componentCalls).not.toHaveBeenCalled();
  component.emit('mount').emit('unmount', 42);
  expect(componentCalls.mock.calls).toEqual([[undefined], [42]]);
  expect(lifecycleCalls.mock.calls).toEqual([[], []]);
  component.lifecycle.destroy();
});

test('destroy during dispatch clears both maps before later cleanup and finishes only the current snapshot', () => {
  const component = compose();
  const calls: string[] = [];
  const maps = observeMaps(() => {
    component.on('change', () => {
      calls.push('first');
      component.lifecycle.destroy();
    });
    component.on('change', () => calls.push('second'));
    component.lifecycle.onUnmount(() => calls.push('unmount'));
  });
  let sizes: number[] = [];
  component.resources!.add(() => {
    calls.push('cleanup');
    sizes = maps.map(map => map.size);
    component.emit('change');
  });
  component.lifecycle.mount();
  component.emit('change').emit('change');
  expect(sizes).toEqual([0, 0]);
  expect(calls).toEqual(['first', 'unmount', 'cleanup', 'second']);
});

test('destroy from an unmount listener can release the channel during that unmount', () => {
  const { lifecycle } = compose();
  const last = mock(() => {});
  lifecycle.onUnmount(lifecycle.destroy);
  lifecycle.onUnmount(last);
  lifecycle.mount();
  lifecycle.unmount();
  expect(last).toHaveBeenCalledTimes(1);
  lifecycle.mount();
  expect(lifecycle.isMounted()).toBe(false);
});
