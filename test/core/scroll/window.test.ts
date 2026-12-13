import { describe, expect, test } from "bun:test";
import { createWindow, uniformRange, variableRange, type Slot, type WindowPlan } from "../../../src/core/scroll/window";

const slot = (index: number): Slot<number> => ({ key: index, index, occurrence: index });
const plan: WindowPlan<number> = {
  count: 10000, loop: false, identity: "key", revision: 0,
  key: index => index, range: uniformRange(10),
};

describe("scroll windows", () => {
  test("a bounded server preview is adopted, and a focus pin survives until released", () => {
    const seed = { id: 21 };
    const anchors: unknown[] = [];
    const retired: number[] = [];
    const view = createWindow<number, { id: number }>({
      mount: item => ({ id: item.key }),
      unmount: node => retired.push(node.id),
      order: (_, fixed) => anchors.push(fixed),
    }, [[slot(21), seed]]);
    view.update({ ...plan, preview: { index: 21, limit: 3 } }, 180, 90);
    expect(view.entries.map(entry => entry.slot.index)).toEqual([20, 21, 22]);
    expect(view.entries[1]!.node).toBe(seed);
    view.update(plan, 99000, 20, [slot(21)]);
    expect(view.entries.map(entry => entry.slot.index)).toEqual([21, 9900, 9901]);
    expect(anchors.at(-1)).toBe(seed);
    expect(retired).toEqual([20, 22]);
    view.update(plan, 99000, 20);
    expect(retired).toEqual([20, 22, 21]);
    expect(view.update(plan, 99000, 20)).toBe(false);
  });

  test("short loops keep distinct occurrences and recycle a bounded number of nodes", () => {
    let made = 0;
    let disposed = 0;
    const view = createWindow<number, { index: number }>({
      keep: 2,
      mount: (item, reused) => {
        if (!reused) made++;
        const node = reused ?? { index: -1 };
        node.index = item.index;
        return node;
      },
      unmount() {}, order() {}, dispose() { disposed++; },
    });
    const short = { ...plan, identity: "occurrence" as const, loop: true, count: 2 };
    view.update(short, -10, 30);
    expect(view.entries.map(e => e.slot.occurrence)).toEqual([-1, 0, 1]);
    expect(view.entries.map(e => e.node.index)).toEqual([1, 0, 1]);
    expect(new Set(view.entries.map(e => e.node)).size).toBe(3);
    view.update(short, 40, 30);
    expect(view.entries.map(e => e.node.index)).toEqual([0, 1, 0]);
    expect([made, disposed]).toEqual([4, 1]);
    view.destroy();
    expect(disposed).toBe(made);
    expect(view.entries).toHaveLength(0);
  });

  test("variable heights use half-open edges, including negative laps", () => {
    const offsets = [0, 10, 40, 60];
    const range = variableRange(3, index => offsets[index]!);
    expect(range(10, 30)).toEqual([1, 1]);
    expect(range(-20, 30)).toEqual([-1, 0]);
    expect(range(39, 22)).toEqual([1, 3]);
    expect(uniformRange(10, 1)(0, 20)).toEqual([-1, 2]);
  });
});
