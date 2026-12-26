// Three-engine browser check for material/core/motion (#2092):
// verifies real requestAnimationFrame settle time and overshoot against the M3
// spring tokens, prefers-reduced-motion default jump, and mid-flight stop/retarget
// in Chromium, Firefox, and WebKit.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { engines, test, type Browser, type BrowserContext } from "./fixtures";
import type { MotionScheme, MotionSpringToken, SpringEvalOptions, SpringRun, SpringRunOptions, SpringSample, SpringSpec } from "../src/core/motion/spring";

engines("chromium", "firefox", "webkit");

type MotionWindow = Window & {
  __motion: {
    motionSpring: (token: MotionSpringToken, scheme?: MotionScheme) => SpringSpec;
    runSpring: (spec: SpringSpec, options: SpringRunOptions) => SpringRun;
    evaluateSpring: (spec: SpringSpec, elapsedMs: number, options?: SpringEvalOptions) => SpringSample;
  };
};

const repoRoot = resolve(import.meta.dir, "..");
let js = "";

test.beforeAll(async () => {
  const bundle = await Bun.build({
    entrypoints: ["motion-spring-entry.ts"],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "virtual-entry",
      setup(build) {
        build.onResolve({ filter: /^motion-spring-entry\.ts$/ }, () => ({
          path: resolve(repoRoot, "motion-spring-entry.ts"),
        }));
        build.onLoad({ filter: /motion-spring-entry\.ts$/ }, () => ({
          contents: `
import { evaluateSpring, motionSpring, runSpring } from ${JSON.stringify(resolve(repoRoot, "src/core/motion/index.ts"))};
(window as unknown as { __motion: unknown }).__motion = { evaluateSpring, motionSpring, runSpring };
`,
          loader: "ts",
        }));
      },
    }],
  });
  assert(bundle.success, bundle.logs.join("\n"));
  js = await bundle.outputs[0]!.text();
});

async function runInBrowser(browser: Browser) {
  const context: BrowserContext = await browser.newContext();
  try {
    const page = await context.newPage();
    await page.setContent(`<!doctype html><html><body><div id="box"></div><script>${js}</script></body></html>`);

    // 1. Expressive fast-spatial (ζ = 0.6, k = 800): overshoots ~9.5%, settles ~420ms
    const exprFast = await page.evaluate(async () => {
      const { motionSpring, runSpring } = (window as unknown as MotionWindow).__motion;
      const box = document.getElementById("box")!;
      const values: number[] = [];
      const t0 = performance.now();
      const run = runSpring(motionSpring("fast-spatial", "expressive"), {
        from: 0,
        to: 1,
        onFrame: (v: number) => {
          values.push(v);
          box.style.transform = `scale(${v})`;
        },
      });
      const settled = await run.finished;
      const elapsedMs = performance.now() - t0;
      return {
        settled,
        elapsedMs,
        count: values.length,
        peak: Math.max(...values),
        last: values[values.length - 1],
      };
    });
    assert.equal(exprFast.settled, true, "expressive fast-spatial should settle");
    assert.equal(exprFast.last, 1, "expressive fast-spatial should land on exact 1");
    assert(exprFast.count >= 5, `expected multiple rAF frames, got ${exprFast.count}`);
    assert(
      exprFast.peak > 1.06 && exprFast.peak < 1.12,
      `expressive fast-spatial peak ${exprFast.peak.toFixed(4)} outside expected ~1.095 overshoot`,
    );
    assert(
      exprFast.elapsedMs >= 320 && exprFast.elapsedMs <= 900,
      `expressive fast-spatial settle ${exprFast.elapsedMs.toFixed(1)}ms outside expected ~420ms window`,
    );

    // 2. Standard fast-spatial (ζ = 0.9, k = 1400): minimal bounce (<= 1.01), settles faster (~230ms)
    const stdFast = await page.evaluate(async () => {
      const { motionSpring, runSpring } = (window as unknown as MotionWindow).__motion;
      const values: number[] = [];
      const t0 = performance.now();
      const run = runSpring(motionSpring("fast-spatial", "standard"), {
        from: 0,
        to: 1,
        onFrame: (v: number) => values.push(v),
      });
      const settled = await run.finished;
      const elapsedMs = performance.now() - t0;
      return { settled, elapsedMs, peak: Math.max(...values), last: values[values.length - 1] };
    });
    assert.equal(stdFast.settled, true, "standard fast-spatial should settle");
    assert.equal(stdFast.last, 1, "standard fast-spatial should land on exact 1");
    assert(stdFast.peak <= 1.01, `standard fast-spatial peak ${stdFast.peak.toFixed(4)} exceeded 1.01`);
    assert(stdFast.elapsedMs <= 700, `standard fast-spatial settle ${stdFast.elapsedMs.toFixed(1)}ms too slow`);

    // 3. Critically damped default-effects (ζ = 1.0, k = 1600): zero overshoot
    const effects = await page.evaluate(async () => {
      const { motionSpring, runSpring } = (window as unknown as MotionWindow).__motion;
      const values: number[] = [];
      const t0 = performance.now();
      const run = runSpring(motionSpring("default-effects"), {
        from: 0,
        to: 1,
        onFrame: (v: number) => values.push(v),
      });
      const settled = await run.finished;
      const elapsedMs = performance.now() - t0;
      return { settled, elapsedMs, peak: Math.max(...values), last: values[values.length - 1] };
    });
    assert.equal(effects.settled, true, "default-effects should settle");
    assert.equal(effects.last, 1, "default-effects should land on exact 1");
    assert(effects.peak <= 1, `default-effects peak ${effects.peak.toFixed(4)} overshot 1`);

    // 4. Mid-flight stop() returns live { value, velocity } for seamless retargeting
    const retarget = await page.evaluate(async () => {
      const { motionSpring, runSpring } = (window as unknown as MotionWindow).__motion;
      const spec = motionSpring("default-spatial", "expressive");
      const first = runSpring(spec, { from: 0, to: 1, onFrame: () => {} });
      await new Promise((r) => setTimeout(r, 45));
      const state = first.stop();
      const firstSettled = await first.finished;
      const backFrames: number[] = [];
      const second = runSpring(spec, {
        from: state.value,
        to: 0,
        velocity: state.velocity,
        onFrame: (v: number) => backFrames.push(v),
      });
      const secondSettled = await second.finished;
      return {
        state,
        firstSettled,
        secondSettled,
        lastBack: backFrames[backFrames.length - 1],
      };
    });
    assert.equal(retarget.firstSettled, false, "stopped run must resolve finished to false");
    assert(retarget.state.value > 0 && retarget.state.value < 1.05, `unexpected stop value ${retarget.state.value}`);
    assert(retarget.state.velocity > 0, `expected positive stop velocity, got ${retarget.state.velocity}`);
    assert.equal(retarget.secondSettled, true, "retargeted run must settle");
    assert.equal(retarget.lastBack, 0, "retargeted run must land on exact 0");

    // 5. Reduced motion on by default: immediate jump to target without rAF
    await page.emulateMedia({ reducedMotion: "reduce" });
    const reduced = await page.evaluate(async () => {
      const { motionSpring, runSpring } = (window as unknown as MotionWindow).__motion;
      const values: number[] = [];
      const t0 = performance.now();
      const run = runSpring(motionSpring("slow-spatial"), {
        from: 0,
        to: 1,
        onFrame: (v: number) => values.push(v),
      });
      const settled = await run.finished;
      const elapsedMs = performance.now() - t0;
      return { settled, elapsedMs, values };
    });
    assert.equal(reduced.settled, true);
    assert.deepEqual(reduced.values, [1]);
    assert(reduced.elapsedMs < 50, `reduced motion took ${reduced.elapsedMs.toFixed(1)}ms`);
  } finally {
    await context.close();
  }
}

test("material/core/motion runSpring in three engines", async ({ browser }) => {
  await runInBrowser(browser);
});
