// The reference predates the shared engine. Replay the six captured throws and
// six boundary cases on the same virtual clock, without trimming idle frames.
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright";
import { replayBundle } from "./builds";
import { open, serve } from "./driver";
import { checkWheel } from "./wheel";
import baseline from "./exact-frames.json";
import streams from "./exact-streams.json";

const server = serve({ engineReplay: await replayBundle() });
try {
  const safari = await webkit.launch();
  try {
    const page = await safari.newPage({ viewport: { width: 1200, height: 700 }, reducedMotion: "no-preference" });
    assert.ok(server.port);
    await open(page, server.port, "engineReplay");
    await checkWheel(page, baseline.unit);
  } finally {
    await safari.close();
  }
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 700 }, reducedMotion: "no-preference" });
    const errors: string[] = [];
    page.on("pageerror", error => errors.push(error.message));
    assert.ok(server.port, "Expected an HTTP port for the replay");
    await open(page, server.port, "engineReplay");
    await checkWheel(page, baseline.unit);
    assert.deepEqual(streams.map(stream => stream.name).sort(), Object.keys(baseline.runs).sort());
    let samples = 0;
    for (const stream of streams) {
      const expected = baseline.runs[stream.name as keyof typeof baseline.runs];
      const actual = await page.evaluate(({ stream, unit }) => {
        const driver = window as unknown as { run(s: typeof stream, landing: string, pitch: number): Promise<typeof expected> };
        return driver.run(stream, "A", unit);
      }, { stream, unit: baseline.unit });
      assert.equal(actual.positions.length, expected.positions.length, stream.name);
      for (const [i, px] of expected.positions.entries()) {
        assert.equal(actual.positions[i], px, `${stream.name} sample ${i} expected ${px} px, got ${actual.positions[i]} px`);
      }
      // This also checks the release decision, capture, wheel cancellation,
      // selection, resize continuity and time of rest.
      assert.deepEqual(actual, expected, stream.name);
      samples += actual.positions.length;
    }
    assert.deepEqual(errors, []);
    assert.equal(streams.length, 12);
    assert.equal(samples, 1826);
    console.log(`carousel parity (10 vs ${baseline.referenceRevision.slice(0, 9)}, 2 wheel turns vs ${baseline.wheelRevision.slice(0, 9)}) — 12/12, ${samples} samples, maximum difference 0 px`);
  } finally {
    await browser.close();
  }
} finally {
  server.stop(true);
}
