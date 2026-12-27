// Observe actual storage synchronously. A silent emit after destroy alone
// cannot distinguish releasing the listeners from just blocking dispatch.
export function observeMaps(run: () => void) {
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
