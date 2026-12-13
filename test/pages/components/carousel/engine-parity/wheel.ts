// Real WheelEvents on a 1050 px multi-browse loop, on the replay's 60 Hz clock.
import assert from "node:assert/strict";
import type { Page } from "playwright";

const train = (deltas: number[], interval = 16) => deltas.map((dx, i) =>
  ({ type: "wheel", x: 525, dx, dy: 0, t: i * interval }));
const swipe = (peak: number) => train(Array.from({ length: 45 }, (_, i) =>
  Number((peak * (i < 4 ? (i + 1) / 4 : 0.9 ** (i - 3))).toFixed(3))));
type Steps = ReturnType<typeof train>;
type Trace = { positions: number[]; moving: boolean; rest: number[][]; prevented: Record<number, boolean> };

export async function checkWheel(page: Page, unit: number): Promise<void> {
  const replay = async (steps: Steps) => {
    const trace = await page.evaluate(({ steps, unit }) =>
      (window as unknown as { run(s: { steps: Steps }, landing: string, unit: number): Promise<Trace> })
        .run({ steps }, "A", unit), { steps, unit });
    assert.equal(trace.moving, false);
    assert.equal(Object.values(trace.prevented).filter(Boolean).length, steps.length);
    const positions = trace.positions.map(px => px - 100 * unit);
    return { positions, end: positions.at(-1)!, rest: trace.rest };
  };
  for (const gap of [150, 250, 400]) {
    const { end } = await replay(train(Array(4).fill(100), gap));
    console.log("Wheel stops at", gap, "ms spacing", end / unit);
    assert.ok(Math.abs(end - 4 * unit) < 0.001, "each separate wheel turn advances at " + gap + " ms");
  }
  const mouse = await replay(train(Array(8).fill(12), 28));
  const gentle = await replay(swipe(8));
  const strong = await replay(swipe(32));
  const late = await replay([...swipe(32), { ...train([1])[0]!, t: 954 }]);
  const stray = await replay(train([1]));
  console.log("Wheel replay, final pixels", { mouse: mouse.end, gentle: gentle.end, strong: strong.end, late: late.end, stray: stray.end });
  for (const [label, trace] of [["mouse", mouse], ["gentle", gentle], ["strong", strong]] as const) {
    assert.ok(trace.end >= unit - 0.001, label + " advances at least one stop");
    assert.equal(trace.positions[0], 0, label + " uses the spring from the first event");
    assert.ok(trace.positions.some(px => px > 0 && px < unit), label + " paints intermediate frames");
    assert.ok(trace.positions.every((px, i, all) => !i || px >= all[i - 1]! - 0.001), label + " never snaps back");
    assert.equal(trace.rest.length, 1, label + " settles once");
  }
  assert.ok(Math.abs(mouse.end - unit) < 0.001);
  assert.ok(Math.abs(gentle.end - unit) < 0.001);
  assert.ok(strong.end > gentle.end + 1);
  assert.deepEqual(late.rest, strong.rest, "a stray pixel after 250 ms cannot restart a settle");
  assert.ok(stray.positions.every(px => px === 0), "one pixel at rest never displaces the strip");
}
