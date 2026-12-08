import { describe, expect, test } from "bun:test";
import { observeCanvasResize } from "../../../src/core/canvas/resize";

describe("observeCanvasResize", () => {
  test("fires immediately on first non-zero width, then debounces subsequent resizes at 100 ms", async () => {
    const originalRO = globalThis.ResizeObserver;
    const originalWindow = globalThis.window;
    const originalClearTimeout = globalThis.clearTimeout;

    let callback: ResizeObserverCallback | null = null;
    class FakeResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        callback = cb;
      }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    }

    const scheduled: Array<{ id: number; fn: () => void; ms: number; cleared: boolean }> = [];
    let nextId = 1;
    const fakeClearTimeout = (id?: number): void => {
      const entry = scheduled.find((item) => item.id === id);
      if (entry) entry.cleared = true;
    };
    const fakeWindow = {
      setTimeout(fn: () => void, ms: number): number {
        const entry = { id: nextId++, fn, ms, cleared: false };
        scheduled.push(entry);
        return entry.id;
      },
      clearTimeout: fakeClearTimeout,
    };

    Object.assign(globalThis, { ResizeObserver: FakeResizeObserver, window: fakeWindow, clearTimeout: fakeClearTimeout });
    try {
      let calls = 0;
      const element = { ownerDocument: { defaultView: null } } as unknown as HTMLElement;
      const canvas = {} as HTMLCanvasElement;
      const stop = observeCanvasResize(element, canvas, () => {
        calls++;
      });

      const emit = (width: number) => {
        callback!(
          [{ contentRect: { width } } as unknown as ResizeObserverEntry],
          {} as ResizeObserver,
        );
      };

      // A zero-width observation (e.g. hidden/detached) does not trigger or consume initial paint.
      emit(0);
      expect(calls).toBe(0);
      expect(scheduled.length).toBe(0);

      // First real layout width paints immediately without scheduling the 100 ms debounce.
      emit(200);
      expect(calls).toBe(1);
      expect(scheduled.length).toBe(0);

      // Subsequent real resize is debounced at 100 ms.
      emit(300);
      expect(calls).toBe(1);
      expect(scheduled.length).toBe(1);
      expect(scheduled[0]!.ms).toBe(100);

      // A second rapid resize resets the timer.
      emit(360);
      expect(scheduled[0]!.cleared).toBe(true);
      expect(scheduled.length).toBe(2);
      expect(calls).toBe(1);

      // Firing the pending timer executes the debounced callback once.
      scheduled[1]!.fn();
      expect(calls).toBe(2);

      stop();
    } finally {
      Object.assign(globalThis, { ResizeObserver: originalRO, window: originalWindow, clearTimeout: originalClearTimeout });
    }
  });

  test("fires immediately when the first non-zero width is 1 px or 0.5 px", () => {
    const originalRO = globalThis.ResizeObserver;
    const originalWindow = globalThis.window;
    const originalClearTimeout = globalThis.clearTimeout;

    let callback: ResizeObserverCallback | null = null;
    class FakeResizeObserver {
      constructor(cb: ResizeObserverCallback) {
        callback = cb;
      }
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    }

    const scheduled: Array<{ id: number; fn: () => void; ms: number }> = [];
    const fakeWindow = {
      setTimeout(fn: () => void, ms: number): number {
        scheduled.push({ id: scheduled.length + 1, fn, ms });
        return scheduled.length;
      },
      clearTimeout(): void {},
    };

    Object.assign(globalThis, { ResizeObserver: FakeResizeObserver, window: fakeWindow, clearTimeout: fakeWindow.clearTimeout });
    try {
      for (const initialWidth of [1, 0.5]) {
        let calls = 0;
        const element = { ownerDocument: { defaultView: null } } as unknown as HTMLElement;
        const canvas = {} as HTMLCanvasElement;
        const stop = observeCanvasResize(element, canvas, () => {
          calls++;
        });
        callback!(
          [{ contentRect: { width: 0 } } as unknown as ResizeObserverEntry],
          {} as ResizeObserver,
        );
        expect(calls).toBe(0);
        callback!(
          [{ contentRect: { width: initialWidth } } as unknown as ResizeObserverEntry],
          {} as ResizeObserver,
        );
        expect(calls).toBe(1);
        expect(scheduled.length).toBe(0);
        stop();
      }
    } finally {
      Object.assign(globalThis, { ResizeObserver: originalRO, window: originalWindow, clearTimeout: originalClearTimeout });
    }
  });
});
