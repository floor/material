/**
 * Browser reproduction for along-axis wheel turns on a snapping carousel
 * (Chromium + WebKit, against the built `./dist` bundle on a deterministic
 * 60 Hz clock):
 * - mouse (8 x 12 px at 28 ms): advances cleanly one stop without pulling back
 * - gentle trackpad swipe (peak 8 px, 45 frames): advances one stop smoothly
 * - strong trackpad swipe (peak 32 px, 45 frames): projects past the gentle stop
 * - late 1 px stray event after 250 ms: does not restart the settle
 * - lone 1 px stray event at rest: never displaces the strip
 *
 *   bun run build && bun run scripts/check-carousel-wheel-snap.ts
 *
 * Converted from scripts/check-carousel-wheel-snap.ts: its loop over Chromium
 * and WebKit is gone, and each project runs the body once. Its server starts
 * in `beforeAll` and stops in `afterAll`. The script exited 1 on failures; the
 * test throws them.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { engines, test, type Page } from "./fixtures";

const root = resolve(import.meta.dir, "..");
const dist = resolve(root, "dist");

const html = `<!doctype html><html data-theme="baseline"><meta charset="utf-8">
<link rel="stylesheet" href="/dist/styles.css">
<body style="margin:0;padding:20px"><div id="host"></div>
<script type="module">
import { createCarousel } from "/dist/components/carousel/index.js";

const real = {
  raf: window.requestAnimationFrame.bind(window),
  caf: window.cancelAnimationFrame.bind(window),
  now: performance.now.bind(performance),
  timeout: window.setTimeout.bind(window),
  clear: window.clearTimeout.bind(window),
};
const realFrames = (n) => new Promise((done) => {
  const tick = () => (n-- > 0 ? real.raf(tick) : done());
  tick();
});

let now = 0;
let ids = 0;
let queue = new Map();
let timers = new Map();

const fake = (on) => {
  if (on) {
    now = 1000;
    queue = new Map();
    timers = new Map();
    window.setTimeout = (run, delay = 0) => { timers.set(++ids, [now + delay, run]); return ids; };
    window.clearTimeout = (id) => { timers.delete(id); };
    performance.now = () => now;
    window.requestAnimationFrame = (run) => { queue.set(++ids, run); return ids; };
    window.cancelAnimationFrame = (id) => { queue.delete(id); };
  } else {
    delete performance.now;
    window.requestAnimationFrame = real.raf;
    window.cancelAnimationFrame = real.caf;
    window.setTimeout = real.timeout;
    window.clearTimeout = real.clear;
  }
};

const flushTimers = (until) => {
  for (;;) {
    let earliest = null;
    for (const [id, entry] of timers) {
      if (entry[0] <= until && (!earliest || entry[0] < earliest[1])) earliest = [id, entry[0], entry[1]];
    }
    if (!earliest) break;
    timers.delete(earliest[0]);
    now = earliest[1];
    earliest[2]();
  }
  now = until;
};

const stepFrame = () => {
  const batch = [...queue.values()];
  queue.clear();
  for (const run of batch) run(now);
};

let current = null;
window.runWheel = async (steps) => {
  fake(false);
  current?.destroy();
  const host = document.getElementById("host");
  host.replaceChildren();
  const box = document.createElement("div");
  box.style.cssText = "width:1050px;height:240px";
  host.append(box);
  const slides = Array.from({ length: 200 }, (_, i) => ({
    title: "Item " + (i + 1),
    image: "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="240"><rect width="320" height="240" fill="#88a"/></svg>'),
    alt: "",
  }));
  current = createCarousel({
    variant: "multi-browse",
    loop: true,
    snap: true,
    initialSlide: 100,
    slides,
    parent: box,
  });
  await realFrames(4);

  const scroller = current.element.querySelector(".mtrl-carousel__scroller");
  const readSlideLeft = (idx) => {
    const el = current.element.querySelector('.mtrl-carousel__item[data-index="' + idx + '"]');
    if (!el) return null;
    const m = el.style.transform.match(/translate3d\\(([-\\d.]+)px/);
    return m ? Number(m[1]) : 0;
  };
  const baseLeft = readSlideLeft(100);
  const nextLeft = readSlideLeft(101);
  const pitch = nextLeft - baseLeft;

  const rest = [];
  let wasMoving = false;

  fake(true);
  const start = now;
  const positions = [];
  const prevented = [];

  const readPos = () => {
    // Reconstruct unwrapped travel relative to initialSlide 100 using visible slides.
    let best = null;
    for (const el of current.element.querySelectorAll(".mtrl-carousel__item")) {
      if (el.hasAttribute("data-offscreen")) continue;
      const idx = Number(el.dataset.index);
      if (idx < 100) continue;
      const m = el.style.transform.match(/translate3d\\(([-\\d.]+)px/);
      if (!m) continue;
      const x = Number(m[1]);
      if (best === null || Math.abs(x - baseLeft) < Math.abs(best.x - baseLeft)) {
        best = { idx, x };
      }
    }
    return best ? (best.idx - 100) * pitch - (best.x - baseLeft) : 0;
  };

  let cursor = 0;
  const maxStepT = steps.length ? steps[steps.length - 1].t : 0;
  for (let tick = 0; tick < 240; tick++) {
    const target = start + tick * (1000 / 60);
    while (cursor < steps.length && start + steps[cursor].t <= target) {
      const s = steps[cursor++];
      flushTimers(start + s.t);
      const ev = new WheelEvent("wheel", {
        deltaX: s.dx,
        deltaY: 0,
        deltaMode: 0,
        bubbles: true,
        cancelable: true,
      });
      Object.defineProperty(ev, "timeStamp", { value: now });
      scroller.dispatchEvent(ev);
      prevented.push(ev.defaultPrevented);
    }
    flushTimers(target);
    if (queue.size > 0) wasMoving = true;
    stepFrame();
    if (wasMoving && queue.size === 0) {
      wasMoving = false;
      rest.push([Math.round(now - start), current.getValue()]);
    }
    positions.push(readPos());
    if (target > start + maxStepT + 400 && queue.size === 0 && timers.size === 0) break;
  }
  const moving = queue.size > 0;
  const value = current.getValue();
  fake(false);
  return { pitch, positions, end: positions.at(-1), moving, rest, prevented, value };
};
window.ready = true;
</script>`;

let server: ReturnType<typeof Bun.serve>;

test.beforeAll(() => {
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const p = new URL(req.url).pathname;
      if (p === "/") return new Response(html, { headers: { "content-type": "text/html" } });
      if (p.startsWith("/dist/")) {
        for (const name of [p, `${p}.js`, `${p}/index.js`]) {
          const filename = resolve(dist, name.slice(6));
          if (!filename.startsWith(dist + "/")) continue;
          const file = Bun.file(filename);
          if (await file.exists()) return new Response(file);
        }
      }
      return new Response("", { status: 404 });
    },
  });
});

test.afterAll(() => {
  server.stop(true);
});

const train = (deltas: number[], interval = 16) =>
  deltas.map((dx, i) => ({ dx, t: i * interval }));
const swipe = (peak: number) =>
  train(Array.from({ length: 45 }, (_, i) => Number((peak * (i < 4 ? (i + 1) / 4 : 0.9 ** (i - 3))).toFixed(3))));

type Trace = {
  pitch: number;
  positions: number[];
  end: number;
  moving: boolean;
  rest: Array<[number, number]>;
  prevented: boolean[];
  value: number;
};

const runEngine = async (name: string, page: Page): Promise<void> => {
  const replay = async (steps: ReturnType<typeof train>): Promise<Trace> => {
    const trace = await page.evaluate(
      (s) => (window as unknown as { runWheel: (steps: ReturnType<typeof train>) => Promise<Trace> }).runWheel(s),
      steps,
    );
    assert.equal(trace.moving, false, `${name}: should settle`);
    assert.equal(trace.prevented.filter(Boolean).length, steps.length, `${name}: every wheel event prevented`);
    return trace;
  };

  const mouse = await replay(train(Array(8).fill(12), 28));
  const gentle = await replay(swipe(8));
  const strong = await replay(swipe(32));
  const late = await replay([...swipe(32), { dx: 1, t: 954 }]);
  const stray = await replay(train([1]));
  const notches150 = await replay(train([100, 100, 100, 100], 150));
  const notches250 = await replay(train([100, 100, 100, 100], 250));
  const notches400 = await replay(train([100, 100, 100, 100], 400));
  const unit = mouse.pitch;

  console.log(`${name} wheel replay (pitch=${unit.toFixed(3)}):`, {
    mouse: Number(mouse.end.toFixed(3)),
    gentle: Number(gentle.end.toFixed(3)),
    strong: Number(strong.end.toFixed(3)),
    late: Number(late.end.toFixed(3)),
    stray: Number(stray.end.toFixed(3)),
    notches150: Number(notches150.end.toFixed(3)),
    notches250: Number(notches250.end.toFixed(3)),
    notches400: Number(notches400.end.toFixed(3)),
  });

  for (const [label, trace] of [["mouse", mouse], ["gentle", gentle], ["strong", strong]] as const) {
    assert.ok(trace.end >= unit - 0.5, `${name} ${label}: advances at least one stop (got ${trace.end.toFixed(2)}, unit ${unit.toFixed(2)})`);
    assert.equal(trace.positions[0], 0, `${name} ${label}: uses the spring from the first event (got ${trace.positions[0]})`);
    assert.ok(trace.positions.some((px) => px > 1 && px < unit - 1), `${name} ${label}: paints intermediate frames`);
    assert.ok(trace.positions.every((px, i, all) => !i || px >= all[i - 1]! - 0.5), `${name} ${label}: never snaps back`);
    assert.equal(trace.rest.length, 1, `${name} ${label}: settles once (got ${JSON.stringify(trace.rest)})`);
  }
  assert.ok(Math.abs(mouse.end - unit) < 1, `${name} mouse: lands on one stop (${mouse.end} vs ${unit})`);
  assert.ok(Math.abs(gentle.end - unit) < 1, `${name} gentle: lands on one stop (${gentle.end} vs ${unit})`);
  assert.ok(strong.end > gentle.end + 1, `${name} strong: advances past gentle (${strong.end} vs ${gentle.end})`);
  assert.deepEqual(late.rest, strong.rest, `${name} late: a stray pixel after 250 ms cannot restart a settle`);
  assert.ok(stray.positions.every((px) => Math.abs(px) < 0.01), `${name} stray: one pixel at rest never displaces the strip`);
  for (const [gap, trace] of [[150, notches150], [250, notches250], [400, notches400]] as const) {
    assert.ok(Math.abs(trace.end - 4 * unit) < 2,
      `${name} 4x100px@${gap}ms: expected 4 stops (${(4 * unit).toFixed(2)}), got ${trace.end.toFixed(2)} (value=${trace.value})`);
  }
};

engines("chromium", "webkit");

test.use({ plainChromium: true });

test.use({ contextOptions: { viewport: { width: 1120, height: 400 } } });

test("carousel wheel snap", async ({ page, browserName }) => {
  const failures: string[] = [];
  try {
    page.on("pageerror", (err) => failures.push(`${browserName}: pageerror: ${err.message}`));
    await page.goto(`http://127.0.0.1:${server.port}/`);
    await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);
    await runEngine(browserName, page);
  } catch (error) {
    failures.push(`${browserName}: ${(error as Error).message}`);
  }

  if (failures.length) {
    for (const f of failures) console.error(f);
    throw new Error(failures.join("\n"));
  }
  console.log(`carousel-wheel-snap: ${browserName} passed.`);
});
