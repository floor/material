// test/core/compose/features/events.test.ts
//
// This suite used to replace src/core/state/emitter with a stand-in through
// `mock.module` and assert that each method forwarded to it. Two problems, both
// F6: nothing here exercised the real emitter, so "on forwards to on"
// held whether or not subscription actually worked; and `mock.module` is
// process wide, so the stand-in was installed for every test file loaded after
// this one. Its fake `on` returned the emitter rather than an unsubscribe
// function, which broke unrelated suites that had no idea it existed.
//
// It now runs against the real emitter and asserts that handlers fire, stop
// firing, and are cleaned up.

import { describe, test, expect, beforeEach, mock } from 'bun:test';
import { withEvents } from '../../../../src/core/compose/features/events';
import '../../../setup'; // Import the jsdom setup

describe('withEvents', () => {
  let component;

  beforeEach(() => {
    document.body.innerHTML = '';
    component = {
      element: document.createElement('div'),
      getClass: (name) => `mtrl-${name}`
    };
  });

  test('should add events methods to component', () => {
    const enhanced = withEvents()(component);

    expect(typeof enhanced.on).toBe('function');
    expect(typeof enhanced.off).toBe('function');
    expect(typeof enhanced.emit).toBe('function');
  });

  test('a subscribed handler receives the event', () => {
    const enhanced = withEvents()(component);
    const handler = mock(() => {});

    enhanced.on('click', handler);
    enhanced.emit('click');

    expect(handler).toHaveBeenCalledTimes(1);
  });

  test('emit passes its data to the handler', () => {
    const enhanced = withEvents()(component);
    const handler = mock(() => {});
    const data = { value: 'test' };

    enhanced.on('change', handler);
    enhanced.emit('change', data);

    expect(handler).toHaveBeenCalledWith(data);
  });

  test('emit without data passes undefined', () => {
    const enhanced = withEvents()(component);
    const handler = mock(() => {});

    enhanced.on('focus', handler);
    enhanced.emit('focus');

    expect(handler).toHaveBeenCalledWith(undefined);
  });

  test('off stops the handler receiving the event', () => {
    const enhanced = withEvents()(component);
    const handler = mock(() => {});

    enhanced.on('click', handler);
    enhanced.off('click', handler);
    enhanced.emit('click');

    expect(handler).not.toHaveBeenCalled();
  });

  test('a handler only receives its own event', () => {
    const enhanced = withEvents()(component);
    const click = mock(() => {});
    const change = mock(() => {});

    enhanced.on('click', click);
    enhanced.on('change', change);
    enhanced.emit('click');

    expect(click).toHaveBeenCalledTimes(1);
    expect(change).not.toHaveBeenCalled();
  });

  test('several handlers on one event all receive it', () => {
    const enhanced = withEvents()(component);
    const first = mock(() => {});
    const second = mock(() => {});

    enhanced.on('click', first);
    enhanced.on('click', second);
    enhanced.emit('click');

    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledTimes(1);
  });

  test('on, off and emit return the component for chaining', () => {
    const enhanced = withEvents()(component);
    const handler = () => {};

    expect(enhanced.on('click', handler)).toBe(enhanced);
    expect(enhanced.off('click', handler)).toBe(enhanced);
    expect(enhanced.emit('change')).toBe(enhanced);
  });

  // getCleanup wraps an existing lifecycle.destroy so the emitter is cleared
  // with the component. The original destroy must still run.
  test('destroying through the lifecycle clears the subscriptions', () => {
    const originalDestroy = mock(() => {});
    component.lifecycle = { destroy: originalDestroy };

    const enhanced = withEvents()(component);
    const handler = mock(() => {});
    enhanced.on('click', handler);

    enhanced.lifecycle.destroy();

    expect(originalDestroy).toHaveBeenCalledTimes(1);

    enhanced.emit('click');
    expect(handler).not.toHaveBeenCalled();
  });

  // `on` checks the cleanup scope before subscribing, so a handler added after
  // destruction never fires and never keeps the component alive.
  test('subscribing after destruction does nothing', () => {
    component.lifecycle = { destroy: mock(() => {}) };

    const enhanced = withEvents()(component);
    enhanced.lifecycle.destroy();

    const handler = mock(() => {});
    enhanced.on('click', handler);
    enhanced.emit('click');

    expect(handler).not.toHaveBeenCalled();
  });

  // Dispatch reads the listeners as they were when it started: a handler that
  // subscribes or unsubscribes during the dispatch changes later dispatches only.
  test('additions and removals during dispatch affect later dispatches only', () => {
    const enhanced = withEvents()(component);
    const calls: string[] = [];
    const late = () => { calls.push('late'); };
    const removed = () => { calls.push('removed'); };
    enhanced.on('click', () => {
      calls.push('first');
      enhanced.on('click', late);
      enhanced.off('click', removed);
    });
    enhanced.on('click', removed);

    enhanced.emit('click');
    expect(calls).toEqual(['first', 'removed']);

    calls.length = 0;
    enhanced.emit('click');
    expect(calls).toEqual(['first', 'late']);
  });

  test('handlers run in subscription order', () => {
    const enhanced = withEvents()(component);
    const calls: string[] = [];
    enhanced.on('click', () => { calls.push('first'); });
    enhanced.on('click', () => { calls.push('second'); });
    enhanced.on('click', () => { calls.push('third'); });

    enhanced.emit('click');

    expect(calls).toEqual(['first', 'second', 'third']);
  });

  // One off removes every copy: subscribing the same handler twice runs it
  // twice, and a single off takes both out.
  test('a duplicate handler runs twice and one off removes both copies', () => {
    const enhanced = withEvents()(component);
    const handler = mock(() => {});
    enhanced.on('click', handler);
    enhanced.on('click', handler);

    enhanced.emit('click');
    expect(handler).toHaveBeenCalledTimes(2);

    enhanced.off('click', handler);
    enhanced.emit('click');
    expect(handler).toHaveBeenCalledTimes(2);
  });

  test('each handler receives exactly one data argument, including undefined', () => {
    const enhanced = withEvents()(component);
    const handler = mock((data?: unknown) => {});
    enhanced.on('change', handler);

    enhanced.emit('change', { value: 1 });
    expect(handler.mock.calls[0].length).toBe(1);
    expect(handler.mock.calls[0][0]).toEqual({ value: 1 });

    enhanced.emit('change');
    expect(handler.mock.calls[1].length).toBe(1);
    expect(handler.mock.calls[1][0]).toBeUndefined();
  });

  // One that throws is reported with the current message and the rest still run.
  test('a throwing handler is reported and the rest still run', () => {
    const enhanced = withEvents()(component);
    const logged = mock((...args: unknown[]) => {});
    const original = console.error;
    console.error = logged;
    const calls: string[] = [];
    try {
      enhanced.on('click', () => { calls.push('first'); throw new Error('boom'); });
      enhanced.on('click', () => { calls.push('second'); });
      enhanced.emit('click');
    } finally {
      console.error = original;
    }
    expect(calls).toEqual(['first', 'second']);
    expect(logged).toHaveBeenCalledTimes(1);
    expect(logged.mock.calls[0][0]).toBe('A listener for "click" threw:');
    expect((logged.mock.calls[0][1] as Error).message).toBe('boom');
  });

  test("the component's own keys and their order are preserved", () => {
    const enhanced = withEvents()(component);
    const own = Object.keys(component);
    const keys = Object.keys(enhanced);

    expect(keys.slice(0, own.length)).toEqual(own);
    expect(keys.slice(own.length)).toEqual(['on', 'off', 'emit']);
  });
});
