// scripts/check-timepicker-capture-loss.ts
/**
 * Mid-flick pointer capture loss on the built scroll time picker across
 * Chromium, Firefox and WebKit.
 *
 * Cases per engine:
 * 1. Mid-flick `releasePointerCapture`: the field glides from the last held
 *    sample instead of stopping dead, and the later `pointerup` for the same
 *    pointer is ignored.
 * 2. Held stop (> 100 ms) followed by `releasePointerCapture`: the hold guard
 *    keeps throw speed at zero and the field settles on the nearest value.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { engines, test, type Page } from "./fixtures";

const root = resolve(import.meta.dir, "..");
const html = `<!doctype html><html data-theme="baseline"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="/dist/styles.css"><body style="margin:120px 40px;font-family:sans-serif"><div id="a" style="width:280px"></div>
<script type="module">
import { createTimePicker } from "/dist/components/timepicker/index.js";
window.mount = () => {
  const host = document.getElementById("a");
  host.replaceChildren();
  window.changes = [];
  window.events = [];
  window.pointerId = null;
  window.downTime = null;
  window.lastMoveTime = null;
  window.atLost = null;
  window.lostTimeStamp = null;
  window.glideAfterLost = null;
  window.picker = createTimePicker({ type: "scroll", inline: true, value: "07:46" });
  host.append(window.picker.element);
  window.picker.on("change", () => window.changes.push(window.picker.getValue()));
  const hours = host.querySelector(".mtrl-time-picker__hours");
  const list = hours.querySelector(".mtrl-scroll-field__container");
  window.list = list;
  window.position = () => {
    const row = hours.querySelector("[data-selected]");
    const m = row.style.transform.match(/translate3d\\(0(?:px)?,\\s*([-\\d.]+)px/);
    const dy = m ? Number(m[1]) : 0;
    const pitch = parseFloat(getComputedStyle(hours).getPropertyValue("--mtrl-time-picker-pitch")) || 60;
    return Number(row.textContent) % 12 - dy / pitch;
  };
  list.addEventListener("pointerdown", (ev) => {
    window.pointerId = ev.pointerId;
    window.downTime = ev.timeStamp;
  }, true);
  list.addEventListener("pointermove", (ev) => {
    window.lastMoveTime = ev.timeStamp;
  }, true);
  list.addEventListener("gotpointercapture", () => {
    window.events.push("gotpointercapture");
  });
  list.addEventListener("lostpointercapture", (ev) => {
    if (window.lostTimeStamp !== null) {
      Object.defineProperty(ev, "timeStamp", { value: window.lostTimeStamp });
      window.lostTimeStamp = null;
      window.atLost = window.position();
      window.events.push("lostpointercapture");
      window.glideAfterLost = window.measureAfterLost();
      return;
    }
    window.atLost = window.position();
    window.events.push("lostpointercapture");
  }, true);
  list.ownerDocument.addEventListener("pointerup", () => {
    window.events.push("pointerup");
  }, true);
  window.measureAfterLost = async () => {
    let last = window.atLost;
    let distance = 0;
    const end = performance.now() + 800;
    do {
      await new Promise(requestAnimationFrame);
      const next = window.position();
      distance += (next - last + 18) % 12 - 6;
      last = next;
    } while (performance.now() < end);
    return distance;
  };
};
window.mount();
window.ready = true;
</script>`;

interface Fixture {
  ready?: boolean;
  mount: () => void;
  changes: string[];
  events: string[];
  pointerId: number | null;
  downTime: number | null;
  lastMoveTime: number | null;
  atLost: number | null;
  lostTimeStamp: number | null;
  glideAfterLost: Promise<number> | null;
  list: HTMLElement;
  picker: { getValue: () => string };
  position: () => number;
  measureAfterLost: () => Promise<number>;
}

const failures: string[] = [];
let checks = 0;

const runEngine = async (name: string, page: Page): Promise<void> => {
  const check = async (label: string, fn: () => Promise<void>): Promise<void> => {
    checks++;
    try { await fn(); } catch (error) {
      failures.push(`${name}: ${label}: ${(error as Error).message.split("\n")[0]}`);
    } finally {
      await page.mouse.up().catch(() => {});
    }
  };

  await check("mid-flick releasePointerCapture glides and ignores later pointerup", async () => {
    await page.evaluate(() => (window as unknown as Fixture).mount());
    const box = (await page.locator(".mtrl-time-picker__hours").boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;

    await page.mouse.move(x, y + 60);
    await page.mouse.down();
    // Cross the drag slop so setPointerCapture runs, then flush so
    // gotpointercapture is active before releasePointerCapture.
    await page.mouse.move(x, y + 60 - 12);
    await page.mouse.move(x, y + 60 - 24);
    await page.waitForFunction(() => (window as unknown as Fixture).events.includes("gotpointercapture"), null, { timeout: 1000 });
    const lastY = y + 60 - 6 * 24;

    // Drive the flick with synthetic event times so throw speed and the
    // capture-loss gap do not depend on wall-clock scheduling under CPU load,
    // while still exercising real pointer capture and releasePointerCapture.
    const released = await page.evaluate(({ x, y }) => {
      const w = window as unknown as Fixture;
      const id = w.pointerId;
      if (id === null || !w.list.hasPointerCapture(id)) return false;
      const base = Math.max(performance.now(), (w.lastMoveTime ?? w.downTime ?? 0) + 40);
      for (let i = 2; i <= 6; i++) {
        const ev = new PointerEvent("pointermove", {
          bubbles: true, cancelable: true, composed: true,
          pointerId: id, isPrimary: true, pointerType: "mouse",
          button: 0, buttons: 1, clientX: x, clientY: y + 60 - i * 24,
        });
        Object.defineProperty(ev, "timeStamp", { value: base + (i - 1) * 16 });
        w.list.dispatchEvent(ev);
      }
      w.lostTimeStamp = base + 6 * 16;
      w.list.releasePointerCapture(id);
      return true;
    }, { x, y });
    assert.equal(released, true, "pointer capture must be active before releasePointerCapture");
    // Flush pending pointer capture release across engines without lifting the pointer
    // or adding a slow 1 px vertical stub.
    await page.mouse.move(x + 1, lastY);
    await page.waitForFunction(() => (window as unknown as Fixture).atLost !== null, null, { timeout: 1000 });

    // Send the real pointerup while the glide is in flight: it must be ignored.
    await page.waitForTimeout(60);
    await page.mouse.up();
    const distance = await page.evaluate(() => (window as unknown as Fixture).glideAfterLost!);

    const state = await page.evaluate(() => {
      const w = window as unknown as Fixture;
      return {
        value: w.picker.getValue(),
        changes: [...w.changes],
        events: [...w.events],
        dragging: document.querySelector("[data-dragging]") !== null,
        atLost: w.atLost,
      };
    });

    console.log(`${name} mid-flick capture loss: atLost=${state.atLost?.toFixed(2)} glide=${distance.toFixed(2)} rows value=${state.value} events=${state.events.join("->")}`);
    const lostIndex = state.events.indexOf("lostpointercapture");
    const upIndex = state.events.indexOf("pointerup");
    assert.ok(lostIndex >= 0 && upIndex > lostIndex, `lostpointercapture must precede pointerup (${state.events.join("->")})`);
    assert.ok(distance >= 1.0, `expected mid-flick capture loss to glide >= 1.0 rows, observed ${distance.toFixed(2)} rows (value ${state.value})`);
    assert.equal(state.dragging, false, "data-dragging must be cleared after capture loss");
    assert.equal(state.changes.length, 1, `expected 1 change event, got ${JSON.stringify(state.changes)}`);
  });

  await check("held stop followed by releasePointerCapture settles without throwing", async () => {
    await page.evaluate(() => (window as unknown as Fixture).mount());
    const box = (await page.locator(".mtrl-time-picker__hours").boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;

    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 64, { steps: 6 });
    // Hold still past the 100 ms guard before capture is lost.
    await page.waitForTimeout(160);

    const released = await page.evaluate(() => {
      const w = window as unknown as Fixture;
      const id = w.pointerId;
      if (id === null || !w.list.hasPointerCapture(id)) return false;
      w.list.releasePointerCapture(id);
      return true;
    });
    assert.equal(released, true, "pointer capture must be active before releasePointerCapture");
    // Flush pending pointer capture release with zero vertical movement.
    await page.mouse.move(x + 1, y - 64);
    await page.waitForFunction(() => (window as unknown as Fixture).atLost !== null, null, { timeout: 1000 });

    const measuring = page.evaluate(() => (window as unknown as Fixture).measureAfterLost());
    await page.waitForTimeout(40);
    await page.mouse.up();
    const distance = await measuring;

    const state = await page.evaluate(() => {
      const w = window as unknown as Fixture;
      return {
        value: w.picker.getValue(),
        changes: [...w.changes],
        dragging: document.querySelector("[data-dragging]") !== null,
        atLost: w.atLost,
      };
    });

    console.log(`${name} held-stop capture loss: atLost=${state.atLost?.toFixed(2)} glide=${distance.toFixed(2)} rows value=${state.value}`);
    assert.ok(Math.abs(distance) < 0.7, `expected held stop to settle (< 0.7 rows), observed ${distance.toFixed(2)} rows (value ${state.value})`);
    assert.equal(state.value, "08:46", `expected held drag of one row to settle on 08:46, got ${state.value}`);
    assert.equal(state.dragging, false, "data-dragging must be cleared after capture loss");
    assert.equal(state.changes.length, 1, `expected 1 change event, got ${JSON.stringify(state.changes)}`);
  });

  await check("lostpointercapture with nonzero coords then buttons=0 move then late pointerup glides", async () => {
    await page.evaluate(() => (window as unknown as Fixture).mount());
    const result = await page.evaluate(async () => {
      const w = window as unknown as Fixture;
      const list = w.list;
      const base = performance.now();
      const send = (type: string, offsetMs: number, clientY: number, buttons: number, clientX = 100) => {
        const ev = new PointerEvent(type, {
          bubbles: true, cancelable: true, composed: true,
          pointerId: 11, isPrimary: true, pointerType: "mouse",
          button: 0, buttons, clientX, clientY,
        });
        Object.defineProperty(ev, "timeStamp", { value: base + offsetMs });
        list.dispatchEvent(ev);
      };
      send("pointerdown", 0, 260, 1);
      send("pointermove", 16, 236, 1);
      send("pointermove", 32, 212, 1);
      send("pointermove", 48, 188, 1);
      send("pointermove", 64, 164, 1);
      const beforeLeave = w.position();
      // Chrome release order: lostpointercapture carrying a point that may not
      // be the hand's (x 1196 against the hand's 100, off the track), then a
      // buttons=0 pointermove, then a late pointerup 280 ms later. The loss
      // must release from the last held sample and move nothing synchronously.
      send("lostpointercapture", 80, 140, 0, 1196);
      const afterLoss = w.position();
      send("pointermove", 82, 140, 0, 100);
      const afterLateMove = w.position();
      let last = w.position();
      let distance = 0;
      const end = performance.now() + 800;
      let sentLateUp = false;
      do {
        await new Promise(requestAnimationFrame);
        if (!sentLateUp && performance.now() - base >= 280) {
          sentLateUp = true;
          send("pointerup", 360, 140, 0, 100);
        }
        const next = w.position();
        distance += (next - last + 18) % 12 - 6;
        last = next;
      } while (performance.now() < end);
      return {
        beforeLeave,
        afterLoss,
        afterLateMove,
        distance,
        value: w.picker.getValue(),
        changes: [...w.changes],
        dragging: document.querySelector("[data-dragging]") !== null,
      };
    });

    console.log(`${name} lost(nonzero)->buttons=0->late-up: beforeLeave=${result.beforeLeave.toFixed(2)} afterLoss=${result.afterLoss.toFixed(2)} afterLateMove=${result.afterLateMove.toFixed(2)} glide=${result.distance.toFixed(2)} rows value=${result.value}`);
    assert.equal(result.afterLoss, result.beforeLeave, "the loss event moves nothing synchronously (no jump before any frame)");
    assert.equal(result.afterLateMove, result.beforeLeave, "a buttons=0 move after the session ended is ignored");
    assert.ok(result.distance >= 2.0, `expected lostpointercapture(nonzero) release to glide >= 2.0 rows, observed ${result.distance.toFixed(2)} rows (value ${result.value})`);
    assert.equal(result.dragging, false, "data-dragging must be cleared");
    assert.equal(result.changes.length, 1, `expected 1 change event, got ${JSON.stringify(result.changes)}`);

    // A planted far tail on the capture-loss event must not move the field:
    // the loss releases from the last held sample whatever coordinates it carries.
    const planted = await page.evaluate(async () => {
      const w = window as unknown as Fixture;
      w.mount();
      const list = w.list;
      const base = performance.now();
      const send = (type: string, offsetMs: number, clientY: number, buttons: number, clientX = 100) => {
        const ev = new PointerEvent(type, {
          bubbles: true, cancelable: true, composed: true,
          pointerId: 13, isPrimary: true, pointerType: "mouse",
          button: 0, buttons, clientX, clientY,
        });
        Object.defineProperty(ev, "timeStamp", { value: base + offsetMs });
        list.dispatchEvent(ev);
      };
      send("pointerdown", 0, 260, 1);
      send("pointermove", 16, 236, 1);
      send("pointermove", 32, 212, 1);
      send("pointermove", 48, 188, 1);
      send("pointermove", 64, 164, 1);
      const beforeLoss = w.position();
      send("lostpointercapture", 80, -4096, 0, 100);
      return { beforeLoss, afterLoss: w.position() };
    });
    console.log(`${name} planted -4096 at loss: beforeLoss=${planted.beforeLoss.toFixed(2)} afterLoss=${planted.afterLoss.toFixed(2)}`);
    assert.equal(planted.afterLoss, planted.beforeLoss, "a planted far coordinate on lostpointercapture moves nothing");
  });

  await check("reversed order: buttons=0 move then lostpointercapture(0,0) then late pointerup glides", async () => {
    await page.evaluate(() => (window as unknown as Fixture).mount());
    const result = await page.evaluate(async () => {
      const w = window as unknown as Fixture;
      const list = w.list;
      const base = performance.now();
      const send = (type: string, offsetMs: number, clientY: number, buttons: number, clientX = 100) => {
        const ev = new PointerEvent(type, {
          bubbles: true, cancelable: true, composed: true,
          pointerId: 12, isPrimary: true, pointerType: "mouse",
          button: 0, buttons, clientX, clientY,
        });
        Object.defineProperty(ev, "timeStamp", { value: base + offsetMs });
        list.dispatchEvent(ev);
      };
      send("pointerdown", 0, 260, 1);
      send("pointermove", 16, 236, 1);
      send("pointermove", 32, 212, 1);
      send("pointermove", 48, 188, 1);
      send("pointermove", 64, 164, 1);
      const beforeLeave = w.position();
      // Reversed order: buttons=0 move first, then lostpointercapture at (0,0), then late pointerup 280 ms later.
      send("pointermove", 80, 140, 0, 100);
      send("lostpointercapture", 82, 0, 0, 0);
      let last = w.position();
      let distance = 0;
      const end = performance.now() + 800;
      let sentLateUp = false;
      do {
        await new Promise(requestAnimationFrame);
        if (!sentLateUp && performance.now() - base >= 280) {
          sentLateUp = true;
          send("pointerup", 360, 140, 0, 100);
        }
        const next = w.position();
        distance += (next - last + 18) % 12 - 6;
        last = next;
      } while (performance.now() < end);
      return {
        beforeLeave,
        distance,
        value: w.picker.getValue(),
        changes: [...w.changes],
        dragging: document.querySelector("[data-dragging]") !== null,
      };
    });

    console.log(`${name} buttons=0->lost(0,0)->late-up: beforeLeave=${result.beforeLeave.toFixed(2)} glide=${result.distance.toFixed(2)} rows value=${result.value}`);
    assert.ok(result.distance >= 2.0, `expected buttons=0 release to glide >= 2.0 rows, observed ${result.distance.toFixed(2)} rows (value ${result.value})`);
    assert.equal(result.dragging, false, "data-dragging must be cleared");
    assert.equal(result.changes.length, 1, `expected 1 change event, got ${JSON.stringify(result.changes)}`);
  });

  await check("window blur ends a held drag and settles", async () => {
    await page.evaluate(() => (window as unknown as Fixture).mount());
    const box = (await page.locator(".mtrl-time-picker__hours").boundingBox())!;
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;

    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 64, { steps: 6 });
    await page.waitForTimeout(160);
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await page.waitForTimeout(500);

    const state = await page.evaluate(() => {
      const w = window as unknown as Fixture;
      return {
        value: w.picker.getValue(),
        dragging: document.querySelector("[data-dragging]") !== null,
      };
    });
    assert.equal(state.dragging, false, "data-dragging must be cleared on window blur");
    assert.equal(state.value, "08:46", `expected blur after held drag to settle on 08:46, got ${state.value}`);
  });
};

let server: ReturnType<typeof Bun.serve>;

engines("chromium", "firefox", "webkit");
// The script launched Chromium with chromium.launch().
test.use({ plainChromium: true });
test.use({ contextOptions: { viewport: { width: 400, height: 500 } } });

test.beforeAll(async () => {
  server = Bun.serve({
    port: 0,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/") return new Response(html, { headers: { "content-type": "text/html" } });
      if (!path.startsWith("/dist/")) return new Response("", { status: 404 });
      for (const name of [path, `${path}.js`, `${path}/index.js`]) {
        const file = Bun.file(`${root}${name}`);
        if (await file.exists()) return new Response(file);
      }
      return new Response("", { status: 404 });
    },
  });
});

test.afterAll(() => {
  server.stop(true);
});

test("timepicker capture loss", async ({ page, browserName: name }) => {
  page.on("pageerror", error => failures.push(`${name}: ${error.message}`));
  await page.goto(`http://localhost:${server.port}/`);
  await page.waitForFunction(() => (window as unknown as Fixture).ready);
  await page.waitForTimeout(200);
  await runEngine(name, page);

  if (failures.length) {
    console.error(failures.join("\n"));
    console.error(`${failures.length} of ${checks} checks failed`);
    throw new Error(`${failures.length} of ${checks} checks failed`);
  }
  console.log(`timepicker-capture-loss: ${checks} checks pass`);
});
