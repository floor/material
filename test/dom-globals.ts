// test/dom-globals.ts
//
// bun test runs every file in one process against one global object, and
// test/setup is imported once: a jsdom realm a test swaps in survives the
// file unless every global it touched is put back exactly as it was.
//
// Restoring by assignment is not enough. A global that was absent on entry
// comes back as an own property set to undefined, and one that was inherited
// or non-configurable cannot be written back. Record each property's own
// descriptor, or that there was none, and re-apply that after the test.

export interface GlobalSnapshot {
  name: string;
  descriptor: PropertyDescriptor | undefined;
}

export const snapshotGlobals = (names: readonly string[]): GlobalSnapshot[] =>
  names.map((name) => ({ name, descriptor: Object.getOwnPropertyDescriptor(globalThis, name) }));

export const restoreGlobals = (snapshot: readonly GlobalSnapshot[]): void => {
  for (const { name, descriptor } of snapshot) {
    try {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete (globalThis as unknown as Record<string, unknown>)[name];
    } catch {
      // Non-configurable (bun's own Event, say): the swap could not have
      // changed it, so there is nothing to put back.
    }
  }
};

/** Installs a test environment and returns its teardown. */
export const installGlobals = (values: Record<string, unknown>, cleanup?: () => void): (() => void) => {
  const snapshot = snapshotGlobals(Object.keys(values));
  try {
    for (const { name, descriptor } of snapshot) {
      // Replace configurable accessors without invoking their setters.
      Object.defineProperty(globalThis, name, descriptor?.configurable === false
        ? { value: values[name] }
        : { configurable: true, enumerable: descriptor?.enumerable ?? true, writable: true, value: values[name] });
    }
  } catch (error) {
    restoreGlobals(snapshot);
    throw error;
  }
  return () => {
    try {
      cleanup?.();
    } finally {
      restoreGlobals(snapshot);
    }
  };
};
