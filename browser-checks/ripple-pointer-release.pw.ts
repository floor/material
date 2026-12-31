/** Browser check for per-pointer ripple releases (#1445). Run after build. */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { engines, test, type Page } from "./fixtures";

let server: ReturnType<typeof Bun.serve> | undefined;
let base = "";

engines("chromium", "firefox", "webkit");
test.use({ contextOptions: { hasTouch: true } });

test.beforeAll(async () => {
  const bundle = await Bun.build({
    entrypoints: [resolve("src/core/compose/features/ripple.ts")],
    target: "browser",
    minify: true,
    define: { "process.env.NODE_ENV": '"production"' },
  });
  assert(bundle.success, String(bundle.logs));
  const rippleJs = await bundle.outputs[0].text();

  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/ripple.js") return new Response(rippleJs, { headers: { "Content-Type": "text/javascript" } });
      if (path === "/styles.css") return new Response(Bun.file("dist/styles.css"));
      if (path === "/") {
        return new Response(
          `<!doctype html><html data-theme="baseline"><head><link rel="stylesheet" href="/styles.css"></head>
        <body>
          <div id="parent"><div id="pad" style="width:200px;height:200px">press me</div></div>
          <div id="other" style="width:200px;height:200px">press here</div>
          <script type="module">
            import { createRipple } from "/ripple.js";
            createRipple().mount(document.getElementById("pad"));
            createRipple().mount(document.getElementById("other"));
          </script>
        </body></html>`,
          { headers: { "Content-Type": "text/html" } },
        );
      }
      return new Response("Not found", { status: 404 });
    },
  });
  base = `http://127.0.0.1:${server.port}`;
});

test.afterAll(() => server?.stop());

type WaveState = { active: boolean; fading: boolean };

const waves = (page: Page) => page.evaluate<WaveState[]>(`(() => {
  const waves = [...document.querySelectorAll(".mtrl-ripple-wave")];
  return waves.map((wave) => ({
    active: wave.classList.contains("active") && !wave.classList.contains("fade-out"),
    fading: wave.classList.contains("fade-out"),
  }));
})()`);

const touchAt = (page: Page, phase: "down" | "up", id: number, x: number, y: number) =>
  page.evaluate(({ phase, id, x, y }) => {
    const pad = document.getElementById("pad");
    if (!pad) throw new Error("the pad is gone");
    pad.dispatchEvent(new PointerEvent(
      phase === "down" ? "pointerdown" : "pointerup",
      { pointerId: id, pointerType: "touch", isPrimary: true, bubbles: true, clientX: x, clientY: y },
    ));
  }, { phase, id, x, y });

async function verify(page: Page, engine: string): Promise<void> {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${base}/`, { waitUntil: "load" });
  const pad = page.locator("#pad");
  const box = await pad.boundingBox();
  assert.ok(box, `${engine}: the pad exists`);

  // The mouse button goes down and stays down: its wave is the press it made
  await page.mouse.move(box.x + 30, box.y + 30);
  await page.mouse.down();
  await page.waitForTimeout(80);
  let state = await waves(page);
  assert.equal(state.length, 1, `${engine}: the held mouse press has one wave`);
  assert.equal(state[0].active, true, `${engine}: the mouse wave is active while the button is held`);

  // A touch taps elsewhere on the same element and lifts
  await touchAt(page, "down", 7, box.x + 150, box.y + 150);
  await page.waitForTimeout(80);
  state = await waves(page);
  assert.equal(state.length, 2, `${engine}: the touch press adds its own wave`);
  await touchAt(page, "up", 7, box.x + 150, box.y + 150);
  await page.waitForTimeout(80);

  // The touch release fades only the touch wave; the mouse wave is the
  // mouse's press and must survive it (m3.material.io, applying states, read
  // 2026-12-27: "A ripple overlay signifies a pressed state", pressed being
  // "a user-initiated tap or click" -- one press, one wave, one release)
  state = await waves(page);
  assert.equal(state.filter((wave) => wave.fading).length, 1, `${engine}: only the touch wave fades`);
  assert.equal(state.filter((wave) => wave.active).length, 1, `${engine}: the mouse wave survives the touch release`);
  if (state.length === 2) {
    assert.equal(state[0].active, true, `${engine}: the surviving wave is the mouse's`);
  }

  // The mouse leaving the document releases the mouse press: mouseleave
  // carries no pointer identity of its own, so it belongs to the mouse
  await page.evaluate(`document.dispatchEvent(new MouseEvent("mouseleave"))`);
  await page.waitForTimeout(80);
  state = await waves(page);
  assert.equal(state.filter((wave) => wave.active).length, 0, `${engine}: mouseleave releases the held mouse wave`);

  // A touch press survives a mouseleave: the touch's release is its own
  await touchAt(page, "down", 9, box.x + 100, box.y + 100);
  await page.waitForTimeout(80);
  await page.evaluate(`document.dispatchEvent(new MouseEvent("mouseleave"))`);
  await page.waitForTimeout(80);
  state = await waves(page);
  assert.equal(state.filter((wave) => wave.active).length, 1, `${engine}: a touch wave survives a mouseleave`);
  await touchAt(page, "up", 9, box.x + 100, box.y + 100);
  await page.waitForTimeout(80);

  // The mouse button comes up: nothing is left holding a wave
  await page.mouse.up();
  await page.waitForTimeout(80);
  state = await waves(page);
  assert.equal(state.filter((wave) => wave.active).length, 0, `${engine}: no wave stays active at the end`);

  assert.deepEqual(errors, [], `${engine}: no page errors`);
}

test("native touch ids and a stopped release", async ({ page, browserName }) => {
  await page.goto(base);
  const box = await page.locator("#pad").boundingBox();
  assert.ok(box);
  await page.evaluate(() => {
    const parent = document.getElementById("parent")!;
    parent.addEventListener("pointerup", event => event.stopPropagation());
    parent.addEventListener("pointerdown", event => {
      if (event.pointerType === "touch") {
        parent.dataset.ids = (parent.dataset.ids ?? "") + event.pointerId + ",";
        parent.dataset.presses = (parent.dataset.presses ?? "") + parent.querySelectorAll(".mtrl-ripple-wave:not(.fade-out)").length;
      }
    });
  });
  await page.touchscreen.tap(box.x + 30, box.y + 30);
  const first = await waves(page);
  await page.touchscreen.tap(box.x + 60, box.y + 60);
  const ids = await page.locator("#parent").getAttribute("data-ids");
  console.log(`${browserName}: native touch ids ${ids}`);
  assert.equal(ids?.split(",").filter(Boolean).length, 2);
  assert.equal(await page.locator("#parent").getAttribute("data-presses"), "11", "each press started a wave");
  assert.equal(first.some(wave => wave.active), false, "the first touch ended despite stopped bubbling");
  assert.equal((await waves(page)).some(wave => wave.active), false);
});

test("a new primary touch on a second target ends the abandoned wave", async ({ page, browserName }) => {
  await page.goto(base);
  const states = await page.evaluate(() => {
    const pad = document.getElementById("pad")!;
    const other = document.getElementById("other")!;
    const send = (target: HTMLElement, type: string, pointerId: number) =>
      target.dispatchEvent(new PointerEvent(type, { pointerType: "touch", pointerId, isPrimary: true, bubbles: true }));
    const active = (target: HTMLElement) => target.querySelectorAll(".mtrl-ripple-wave:not(.fade-out)").length;
    send(pad, "pointerdown", 7);
    const first = active(pad);
    send(other, "pointerdown", 8);
    const second = [active(pad), active(other)];
    send(other, "pointerup", 8);
    return [first, second, active(pad), active(other)];
  });
  assert.deepEqual(states, [1, [0, 1], 0, 0], browserName);
});

test("lost releases, cancellation, focus and removal", async ({ page, browserName }) => {
  await page.goto(base);
  const states = await page.evaluate(() => {
    const pad = document.getElementById("pad")!;
    const send = (kind: string, pointerId: number, isPrimary = true, pointerType = "touch") =>
      pad.dispatchEvent(new PointerEvent(kind, { pointerId, isPrimary, pointerType, bubbles: true }));
    const active = () => pad.querySelectorAll(".mtrl-ripple-wave:not(.fade-out)").length;
    const readings: Record<string, number> = {};
    send("pointerdown", 7);
    send("pointerdown", 8);
    readings.replacement = active();
    send("pointerup", 8);
    readings.released = active();
    send("pointerdown", 0, true, "mouse");
    send("pointerdown", 0);
    send("pointerdown", 1, false);
    send("pointerup", 1, false);
    readings.secondFinger = active();
    send("pointercancel", 0);
    readings.cancel = active();
    send("pointerdown", 9);
    window.dispatchEvent(new Event("blur"));
    readings.blur = active();
    send("pointerdown", 10);
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    document.dispatchEvent(new Event("visibilitychange"));
    Reflect.deleteProperty(document, "visibilityState");
    readings.hidden = active();
    send("pointerdown", 11);
    const last = pad.querySelector(".mtrl-ripple-wave:last-child")!;
    pad.remove();
    document.dispatchEvent(new PointerEvent("pointerup", { pointerType: "touch", pointerId: 11 }));
    readings.detachedWave = Number(pad.contains(last));
    return readings;
  });
  assert.deepEqual(states, {
    replacement: 1, released: 0, secondFinger: 2, cancel: 1, blur: 0, hidden: 0, detachedWave: 0,
  }, browserName);
});

test("ripple pointer release", async ({ page, browserName }) => {
  const failures: unknown[] = [];
  try {
    await verify(page, browserName);
  } catch (error) {
    failures.push(error);
  }
  if (failures.length) {
    for (const err of failures) console.error(err);
    throw new Error(failures.map(String).join("\n"));
  }
  console.log("Ripple pointer release check passed.");
});
