// A synchronous logical window. Rendering and measurement belong to the owner.
// A key identifies the data. A signed occurrence identifies one lap's copy.
import { modulo } from "./track";

export interface Slot<K> {
  key: K;
  index: number;
  occurrence: number;
}
export interface WindowPlan<K> {
  count: number;
  revision: number;
  loop: boolean;
  identity: "key" | "occurrence";
  key(index: number): K;
  /** Inclusive, with overscan. May extend beyond either end of a finite track. */
  range(px: number, extent: number): [number, number];
  /** A bounded server preview centred on the selected item. */
  preview?: { index: number; limit: number };
}
type Place<K, N> = (node: N, slot: Slot<K>, px: number) => void;
export interface WindowHooks<K, N> {
  mount(slot: Slot<K>, reusable?: N): N;
  place?: Place<K, N>;
  /** Leave the fixed node in place when ordering its neighbours. */
  order(nodes: readonly N[], fixed?: N): void;
  unmount(node: N, slot: Slot<K>): void;
  /** Key identity keeps a detached node only for that key. Occurrences can recycle. */
  keep?: number;
  dispose?(node: N, slot: Slot<K>): void;
}

export const uniformRange = (pitch: number, overscan = 0): WindowPlan<number>["range"] =>
  (px, extent) => pitch > 0 && extent > 0
    ? [Math.floor(px / pitch) - overscan, Math.ceil((px + extent) / pitch) - 1 + overscan]
    : [0, -1];

/** Prefix offsets include the end at offset(count). No linear walk from row 0. */
export function variableRange(count: number, offset: (index: number) => number, overscan = 0): WindowPlan<number>["range"] {
  const occurrence = (px: number, period: number, trailing: boolean): number => {
    const lap = Math.floor(px / period);
    const local = px - lap * period;
    let low = 0, high = count;
    while (low < high) {
      const mid = (low + high) >>> 1;
      if (trailing ? offset(mid) < local : offset(mid) <= local) low = mid + 1;
      else high = mid;
    }
    return lap * count + low - 1;
  };
  return (px, extent) => {
    const period = count ? offset(count) : 0;
    return period > 0 && extent > 0
      ? [occurrence(px, period, false) - overscan, occurrence(px + extent, period, true) + overscan]
      : [0, -1];
  };
}

type Entry<K, N> = { slot: Slot<K>; node: N };
type Pin<K> = Slot<K> | null | undefined;
export function createWindow<K, N>(hooks: WindowHooks<K, N>, seed: readonly [Slot<K>, N][] = []) {
  let live: Entry<K, N>[] = seed.map(([slot, node]) => ({ slot, node }));
  const pool: Entry<K, N>[] = [];
  let previous: unknown[] = [];
  const discard = (entry: Entry<K, N>): void => hooks.dispose?.(entry.node, entry.slot);
  const retire = (entry: Entry<K, N>): void => {
    hooks.unmount(entry.node, entry.slot);
    if (!hooks.keep) return discard(entry);
    pool.push(entry);
    if (pool.length > hooks.keep) discard(pool.shift()!);
  };
  const clear = (): void => {
    previous = [];
    for (const entry of live) retire(entry);
    live = [];
  };

  function update(plan: WindowPlan<K>, px: number, extent: number, pins: readonly Pin<K>[] = [], place = hooks.place): boolean {
    const { count, loop, identity, preview } = plan;
    if (!count || (preview && preview.limit <= 0)) {
      const changed = live.length > 0;
      clear();
      return changed;
    }
    let [first, last] = plan.range(px, extent);
    const nearest = (index: number) => loop ? index + count * Math.round(((first + last) / 2 - index) / count) : index;
    if (preview && last - first + 1 > preview.limit) {
      first = Math.max(first, Math.min(last - preview.limit + 1, nearest(preview.index) - Math.floor(preview.limit / 2)));
      last = first + preview.limit - 1;
    }
    const byKey = identity === "key";
    const id = (slot: Slot<K>) => byKey ? slot.key : slot.occurrence;
    const signature: unknown[] = [first, last, count, loop, identity, plan.revision];
    for (const pin of pins) signature.push(pin?.key, pin?.index, byKey ? undefined : pin?.occurrence);
    let changed = false;
    if (previous.length !== signature.length || signature.some((value, i) => value !== previous[i])) {
      previous = signature;
      const wanted = new Map<K | number, Slot<K>>();
      for (let at = loop ? first : Math.max(0, first); at <= (loop ? last : Math.min(count - 1, last)); at++) {
        const index = modulo(at, count);
        const slot = { key: plan.key(index), index, occurrence: at };
        wanted.set(id(slot), slot);
      }
      for (const pin of pins) {
        if (!pin || pin.index < 0 || pin.index >= count || plan.key(pin.index) !== pin.key || wanted.has(id(pin))) continue;
        wanted.set(id(pin), byKey ? { ...pin, occurrence: nearest(pin.index) } : pin);
      }
      const retained = new Map<K | number, N>();
      for (const entry of live) {
        const key = id(entry.slot);
        const next = wanted.get(key);
        if (next && next.key === entry.slot.key) retained.set(key, entry.node);
        else retire(entry);
      }
      const staying: N[] = [];
      const next = [...wanted.values()].sort((a, b) => a.occurrence - b.occurrence).map(slot => {
        const key = id(slot);
        if (retained.has(key)) {
          const node = retained.get(key)!;
          staying.push(node);
          return { slot, node };
        }
        const at = byKey ? pool.findIndex(entry => entry.slot.key === slot.key) : pool.length - 1;
        const reusable = at < 0 ? undefined : pool.splice(at, 1)[0]!.node;
        return { slot, node: hooks.mount(slot, reusable) };
      });
      // Recycled occurrences can have the same node order after being detached.
      changed = retained.size !== live.length || retained.size !== next.length
        || next.some((entry, i) => entry.node !== live[i]!.node);
      live = next;
      if (changed) {
        const focused = pins[0] && retained.get(id(pins[0]));
        hooks.order(live.map(entry => entry.node), focused ?? staying[staying.length >> 1]);
      }
    }
    if (place) for (const { slot, node } of live) place(node, slot, px);
    return changed;
  }

  return {
    update, clear,
    get entries(): readonly Entry<K, N>[] { return live; },
    /** A removed record must also leave the detached cache. */
    forget(key: K): void {
      previous = [];
      for (const list of [live, pool]) {
        for (let i = list.length - 1; i >= 0; i--) {
          const entry = list[i]!;
          if (entry.slot.key !== key) continue;
          list.splice(i, 1);
          if (list === live) hooks.unmount(entry.node, entry.slot);
          discard(entry);
        }
      }
    },
    /** A component may keep the last rendered frame after detaching input. */
    destroy(keepMounted = false): void {
      if (!keepMounted) clear();
      for (const entry of pool) discard(entry);
      pool.length = 0;
    },
  };
}
