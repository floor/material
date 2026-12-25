#!/usr/bin/env bun
/** Exercise real captured mouse input and replay sparse pointer delivery on the built scroll picker. */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, firefox, webkit, type Page } from "playwright";

const root = resolve(import.meta.dir, "..");
const html = `<!doctype html><html data-theme="baseline"><meta charset="utf-8">
<link rel="stylesheet" href="/dist/styles.css">
<body style="margin:160px 80px"><main id="picker"></main>
<script type="module">
import { createTimePicker } from "/dist/components/timepicker/index.js";
import { defineTimepicker } from "/dist/elements/timepicker.js";
defineTimepicker();
const host = document.querySelector("#picker");
window.mount = (api, format = "12h") => {
  if (api === "factory") {
    const picker = createTimePicker({ type: "scroll", inline: true, format, value: format === "24h" ? "19:07" : "07:46" });
    host.replaceChildren(picker.element);
  } else {
    host.innerHTML = '<m-timepicker type="scroll" inline value="07:46"></m-timepicker>';
  }
};
</script>`;

const server = Bun.serve({
  port: 0,
  async fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/") return new Response(html, { headers: { "content-type": "text/html" } });
    if (path.startsWith("/dist/")) {
      if (path === "/dist/components/scroll-field/scroll-field.js") {
        const source = await Bun.file(root + path).text();
        const release = "snap: (_px, speed, intent) => snapToAllowedRow(intent.projected, speed, intent.direction),";
        assert.equal(source.split(release).length, 2, "locate the built release calculation");
        return new Response(source.replace(release, `snap: (_px, speed, intent) => {
          const p = pitch();
          const targetPx = snapToAllowedRow(intent.projected, speed, intent.direction);
          window.throwRelease = { at: _px / p, target: targetPx / p, speed };
          return targetPx;
        },`), {
          headers: { "content-type": "text/javascript" },
        });
      }
      for (const name of [path, `${path}.js`, `${path}/index.js`]) {
        const file = Bun.file(root + name);
        if (await file.exists()) return new Response(file);
      }
    }
    return new Response("", { status: 404 });
  },
});

type API = "factory" | "element";
type Sample = [time: number, y: number];
type EventSample = [type: string, time: number, y: number, coalesced?: Sample[]];
type Release = { at: number; target: number; speed: number };
type ReplayRow = [engine: string, label: string, shouldThrow: boolean, samples: EventSample[]];
const archived: ReplayRow[] = await Bun.file(resolve(root, "scripts/fixtures/timepicker-throw-replay.json")).json();
type Trace = Array<{ type: string; timestamp: number; captured: boolean; y: number; coalesced: number }>;

interface Fixture {
  mount: (api: API, format?: "12h" | "24h") => void;
  dispatch: (samples: EventSample[]) => number;
  throwRelease?: Release;
  position: () => number;
  frames: (start: number) => Promise<number>;
  trace: Trace;
  list: HTMLElement;
}

const field = ".mtrl-time-picker__hours";
const motion = (page: Page, at: number) =>
  page.evaluate(at => (window as unknown as Fixture).frames(at), at);

const mount = async (page: Page, api: API, format?: "24h") => {
  await page.evaluate(({ api, format }) => (window as unknown as Fixture).mount(api, format), { api, format });
  await page.locator(`${field} [role="spinbutton"]`).waitFor();
  await page.locator(field).evaluate(hours => {
    const w = window as unknown as Fixture;
    const list = w.list = hours.querySelector<HTMLElement>(".mtrl-scroll-field__container")!;
    w.position = () => {
      const row = hours.querySelector<HTMLElement>("[data-selected]")!;
      const m = row.style.transform.match(/translate3d\(0(?:px)?,\s*([-\d.]+)px/);
      const dy = m ? Number(m[1]) : 0;
      const pitch = parseFloat(getComputedStyle(hours).getPropertyValue("--mtrl-time-picker-pitch")) || 60;
      return Number(row.textContent) % 12 - dy / pitch;
    };
    w.trace = [];
    for (const type of ["pointerdown", "pointermove", "pointerup"]) {
      list.addEventListener(type, raw => {
        const event = raw as PointerEvent;
        w.trace.push({
          type, timestamp: event.timeStamp, captured: list.hasPointerCapture(event.pointerId), y: event.clientY,
          coalesced: event.getCoalescedEvents?.().length ?? 0,
        });
      }, true);
    }
    w.frames = async (start) => {
      let last = start;
      let distance = 0;
      const end = performance.now() + 750;
      do {
        await new Promise(requestAnimationFrame);
        const next = w.position();
        distance += (next - last + 18) % 12 - 6;
        last = next;
      } while (performance.now() < end);
      return distance;
    };
  });
  await page.waitForFunction(() => Number.isFinite((window as unknown as Fixture).position()));
  return (await page.locator(field).boundingBox())!;
};

const setupReplay = (page: Page) => page.evaluate(() => {
  const w = window as unknown as Fixture;
  w.dispatch = samples => {
    const event = (type: string, time: number, clientY: number) => {
      const pointer = new PointerEvent(type, {
        bubbles: true, cancelable: true, composed: true, pointerId: 7, isPrimary: true,
        pointerType: "mouse", button: 0, buttons: type === "pointerup" ? 0 : 1, clientY,
      });
      Object.defineProperty(pointer, "timeStamp", { value: time });
      return pointer;
    };
    let atRelease = 0;
    for (const [type, time, y, coalesced] of samples) {
      if (type === "pointerup") atRelease = w.position();
      const pointer = event(type, time, y);
      if (coalesced) Object.defineProperty(pointer, "getCoalescedEvents", { value: () =>
        coalesced.map(([when, position]) => event("pointermove", when, position)),
      });
      w.list.dispatchEvent(pointer);
    }
    return atRelease;
  };
});
const replay = (page: Page, samples: EventSample[]) => page.evaluate(samples => {
  const w = window as unknown as Fixture;
  return w.frames(w.dispatch(samples));
}, samples);
const replayArchived = (page: Page, samples: EventSample[]) => page.evaluate(samples => {
  const w = window as unknown as Fixture;
  // The instrumented release listener sets this during dispatch.
  const readRelease = () => w.throwRelease;
  w.throwRelease = undefined;
  w.dispatch(samples);
  return readRelease();
}, samples);

const pauseAndFlick = async (page: Page, box: Awaited<ReturnType<typeof mount>>) => {
  const session = await page.context().newCDPSession(page);
  try {
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    const started = Date.now() / 1000;
    const send = async (type: "mousePressed" | "mouseMoved" | "mouseReleased", clientY: number, elapsed: number) => {
      await page.evaluate(() => new Promise(requestAnimationFrame));
      await session.send("Input.dispatchMouseEvent", {
        type, x, y: clientY, button: "left", buttons: type === "mouseReleased" ? 0 : 1,
        clickCount: 1, timestamp: started + elapsed / 1000,
      });
    };
    await send("mousePressed", y, 0);
    await send("mouseMoved", y - 28, 16);
    await page.waitForTimeout(100);
    await send("mouseMoved", y - 140, 136);
    const atRelease = await page.evaluate(() => (window as unknown as Fixture).position());
    await send("mouseReleased", y - 140, 144);
    const trace = await page.evaluate(() => (window as unknown as Fixture).trace);
    const up = trace.at(-1)!;
    assert.ok(up.type === "pointerup" && up.captured, `release did not arrive under capture: ${JSON.stringify(trace)}`);
    assert.ok(up.y < box.y, "released above the field");
    assert.equal(trace.filter(event => event.type === "pointermove" && up.timestamp - event.timestamp <= 100).length, 1, "one delivered move in the final 100 ms");
    return motion(page, atRelease);
  } finally {
    await session.detach();
  }
};

const stalledFlick = async (page: Page, api: API, outside: boolean) => {
  const session = await page.context().newCDPSession(page);
  try {
    let trace: Trace = [];
    // The browser decides when to coalesce, so retry delivery if the renderer
    // did not combine the burst. Once it does, judge the actual throw once.
    for (let attempt = 0; attempt < 3; attempt++) {
      const box = await mount(page, api);
      const x = box.x + box.width / 2;
      const start = box.y + box.height * 0.61;
      const end = box.y + (outside ? -6 : 6);
      const send = (type: "mousePressed" | "mouseMoved" | "mouseReleased", y: number) =>
        session.send("Input.dispatchMouseEvent", {
          type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1,
          clickCount: type === "mouseMoved" ? 0 : 1, timestamp: Date.now() / 1000,
        });
      await page.evaluate(() => new Promise(requestAnimationFrame));
      await send("mousePressed", start);
      await send("mouseMoved", start + (end - start) * 0.14);
      await page.waitForTimeout(125);
      await page.evaluate(() => setTimeout(() => {
        const began = performance.now();
        while (performance.now() - began < 55) { /* simulate rendering work */ }
      }, 15));
      await new Promise(done => setTimeout(done, 22));
      await Promise.all([0.19, 0.28, 0.40, 0.56, 0.76, 1].map((fraction, i) =>
        new Promise((done, reject) => setTimeout(() =>
          send("mouseMoved", start + (end - start) * fraction).then(done, reject), i * 3)),
      ));
      const atRelease = await page.evaluate(() => (window as unknown as Fixture).position());
      await send("mouseReleased", end);
      trace = await page.evaluate(() => (window as unknown as Fixture).trace);
      const up = trace.at(-1)!;
      const recent = trace.filter(event => event.type === "pointermove" && up.timestamp - event.timestamp <= 100);
      if (up.type === "pointerup" && up.captured && recent.length === 1 && recent[0].coalesced >= 5) {
        console.log(`Chromium held mouse: captured up, one recent move with ${recent[0].coalesced} samples`);
        return motion(page, atRelease);
      }
    }
    throw new Error(`expected one coalesced move before captured release: ${JSON.stringify(trace)}`);
  } finally {
    await session.detach();
  }
};

const failures: string[] = [];
let passed = 0;
try {
  for (const [engine, browserType] of Object.entries({ chromium, firefox, webkit })) {
    const browser = await browserType.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
      await page.goto(`http://localhost:${server.port}/`);
      await page.waitForFunction(() => typeof (window as unknown as Fixture).mount === "function");
      await setupReplay(page);
      // Captured browser events from the original stalled and near-edge replays.
      // Use the original 24-hour fixture and measure the release calculation
      // itself, so a full revolution cannot be mistaken for a short settle.
      for (const [source, label, shouldThrow, samples] of archived) {
        if (source !== engine) continue;
        try {
          await mount(page, "factory", "24h");
          const release = await replayArchived(page, samples);
          assert.ok(release, "the release reached the scroll field");
          assert.ok(Math.abs(release.speed) <= 8000.000001, `speed ${release.speed.toFixed(0)} px/s exceeds the cap`);
          assert.equal(Math.round(release.target) !== Math.round(release.at), shouldThrow,
            `speed ${release.speed.toFixed(0)} px/s, projected travel ${(release.target - release.at).toFixed(2)} rows`);
          passed++;
          console.log(`${engine} archived ${label}: ${release.speed.toFixed(0)} px/s`);
        } catch (error) {
          failures.push(`${engine} archived ${label}: ${(error as Error).message}`);
        }
      }
      for (const api of ["factory", "element"] as const) {
        const check = async (name: string, run: () => Promise<number>, shouldGlide = true) => {
          try {
            const distance = await run();
            assert.ok(shouldGlide ? distance > 0.6 : Math.abs(distance) <= 0.51, `${distance.toFixed(2)} rows after release`);
            passed++;
            console.log(`${engine} ${api} ${name}: ${distance.toFixed(2)} rows`);
          } catch (error) {
            failures.push(`${engine} ${api} ${name}: ${(error as Error).message}`);
          }
        };
        for (const [label, offset] of [["inside", 8], ["6 px outside", -6], ["160 px outside", -160], ["above viewport", null]] as const) {
          await check(`accelerating, ${label}`, async () => {
            const box = await mount(page, api);
            const start = box.y + box.height - 4;
            const end = offset === null ? -28 : box.y + offset;
            const moves: EventSample[] = [0.04, 0.11, 0.23, 0.40, 0.64, 1].map((fraction, i) =>
              ["pointermove", 18 * (i + 1), start + fraction * (end - start)],
            );
            return replay(page, [["pointerdown", 0, start], ...moves, ["pointerup", 112, end]]);
          });
        }
        const controls: Array<[string, EventSample[], boolean?]> = [
          ["one final move", [["pointerdown", 0, 250], ["pointermove", 16, 222], ["pointermove", 136, 110], ["pointerup", 144, 110]]],
          ["tied timestamps", [["pointerdown", 0, 250], ["pointermove", 16, 222], ["pointermove", 136, 176], ["pointermove", 136, 110], ["pointerup", 136, 110]]],
          ["release sample", [["pointerdown", 0, 250], ["pointermove", 162, 202], ["pointerup", 186, 168]]],
          ["coalesced moves", [["pointerdown", 0, 250], ["pointermove", 180, 90, [[148, 166], [164, 130], [180, 90]]], ["pointerup", 188, 90]]],
          ["stop then release", [["pointerdown", 0, 250], ["pointermove", 16, 222], ["pointermove", 32, 110], ["pointerup", 212, 110]], false],
          ["stationary up after 125 ms", [["pointerdown", 0, 250], ["pointermove", 16, 110], ["pointerup", 141, 110]], false],
        ];
        for (const [label, events, shouldGlide] of controls) {
          await check(label, async () => { await mount(page, api); return replay(page, events); }, shouldGlide);
        }
        if (engine === "chromium") {
          await check("held mouse with one final move outside", async () => pauseAndFlick(page, await mount(page, api)));
          await check("coalesced held mouse inside during stall", () => stalledFlick(page, api, false));
          await check("coalesced held mouse outside during stall", () => stalledFlick(page, api, true));
        }
      }
    } finally {
      await browser.close();
    }
  }
} finally {
  server.stop(true);
}

console.log(`${passed}/${passed + failures.length} time picker throw checks passed`);
for (const failure of failures) console.error(failure);
if (failures.length) process.exitCode = 1;
