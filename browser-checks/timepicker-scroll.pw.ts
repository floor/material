// scripts/check-timepicker-scroll.ts
/**
 * The scroll time picker in the three engines, on the build.
 *
 * Cases:
 * 1. laid out, hidden and shown, zoomed, moved in the page: the value stays at
 *    the centre and no `change` is fired.
 * 2. wheels and trackpads, as the events come: a click is a value, clicks
 *    make one movement that never stands still or goes back, a trackpad's
 *    distance is followed, zoom and sideways gestures are left to the page.
 * 3. the mouse and touch: a drag follows, a throw lands on a value, a press on
 *    a moving field stops it, a cancelled touch lands, a second finger is
 *    ignored.
 * 4. at rest after each movement one value is at the centre, full size, and
 *    nothing on screen changes any more.
 * 5. Chromium, with a busy page: every painted frame of a fast wheel shows
 *    values. Native scrolling ran ahead of the code and painted none.
 *
 *   bun run build && bun run scripts/check-timepicker-scroll.ts
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { engines, test, type Browser, type Page } from "./fixtures";

const root = resolve(import.meta.dir, "..");
const html = `<!doctype html><html data-theme="baseline"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="/dist/styles.css"><body style="margin:24px;height:3000px;font-family:sans-serif"><div id="a" style="width:280px"></div>
<script type="module">
import { createTimePicker } from "/dist/components/timepicker/index.js";
window.changes = [];
window.make = async (options = {}) => {
  const host = document.getElementById("a");
  host.replaceChildren();
  changes.length = 0;
  window.picker = createTimePicker({ type: "scroll", inline: true, value: "07:46", ...options });
  host.append(picker.element);
  picker.on("change", () => changes.push(picker.getValue()));
  const hours = document.querySelector(".mtrl-time-picker__hours");
  for (let attempt = 0; attempt < 500 && !hours.querySelector('[role="spinbutton"]'); attempt++) {
    await new Promise(resolve => setTimeout(resolve, 0));
  }
};
window.hours = () => document.querySelector(".mtrl-time-picker__hours");
window.list = () => hours().querySelector(".mtrl-scroll-field__list");
window.wheel = (init, delta) => {
  const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 0, ...init });
  if (delta !== undefined) Object.defineProperty(event, "wheelDeltaY", { value: delta });
  list().dispatchEvent(event);
  return event.defaultPrevented;
};
window.position = () => {
  const rows = [...hours().querySelectorAll(".mtrl-scroll-field__item")];
  const row = rows.find(item => item.hasAttribute("data-selected"));
  const m = row.style.transform.match(/translate3d\\(0(?:px)?,\\s*([-\\d.]+)px/);
  const dy = m ? Number(m[1]) : 0;
  const pitch = parseFloat(getComputedStyle(hours()).getPropertyValue("--mtrl-time-picker-pitch")) || 60;
  return Number(row.textContent) % 12 - dy / pitch;
};
await make();
window.ready = true;
</script>`;

const deferredHtml = `<!doctype html><html data-theme="baseline"><meta charset="utf-8"><meta name="viewport" content="width=device-width">
<link rel="stylesheet" href="/dist/styles.css"><body style="margin:24px;font-family:sans-serif"><script type="module">
import { createTimePicker } from "/dist/components/timepicker/index.js";
window.createTimePicker = createTimePicker;
window.ready = true;
</script></body></html>`;

let server: ReturnType<typeof Bun.serve>;

/** What the page offers the cases. */
interface Fixture {
  changes: string[];
  picker: { getValue: () => string; open: () => void; destroy: () => void };
  ready?: boolean;
  make: (options?: object) => Promise<void>;
  hours: () => HTMLElement;
  list: () => HTMLElement;
  wheel: (init: object, delta?: number) => boolean;
  position: () => number;
}
interface Frames { moved: number; back: number; stalled: number; during: number; jerk: number }
type Train = Array<[deltaY: number, wheelDelta: number, mode: number, wait: number]>;

const failures: string[] = [];
let checks = 0;

/** Runs a train of wheel events and reads the field's position on every frame. */
const turn = (page: Page, train: Train): Promise<Frames> => page.evaluate(async (train) => {
  const w = window as unknown as Fixture;
  await w.make();
  await new Promise(done => setTimeout(done, 150));
  let last: number | null = null;
  let turns = 0;
  const read = (): number => {
    const at = w.position();
    if (last !== null) {
      while (at + turns * 12 - last > 6) turns--;
      while (at + turns * 12 - last < -6) turns++;
    }
    return last = at + turns * 12;
  };
  const frames: Array<[number, number]> = [];
  let on = true;
  const tick = (now: number): void => { frames.push([now, read()]); if (on) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
  await new Promise(done => requestAnimationFrame(done));
  const start = performance.now();
  for (const [deltaY, delta, deltaMode, wait] of train) {
    w.wheel({ deltaY, deltaMode }, delta);
    if (wait) await new Promise(done => setTimeout(done, wait));
  }
  const end = performance.now();
  await new Promise(done => setTimeout(done, 1100));
  on = false;
  const steps = frames.map(([, at], i) => i ? at - frames[i - 1][1] : 0);
  const speeds = steps.map((step, i) => i && frames[i][0] > frames[i - 1][0] ? step / (frames[i][0] - frames[i - 1][0]) * 16.7 : 0);
  const during = frames.map(([now], i) => [now, i]).filter(([now]) => now > start + 60 && now < end).map(([, i]) => i);
  return {
    moved: frames[frames.length - 1][1] - frames[0][1],
    back: steps.reduce((sum, step) => sum + Math.max(0, -step), 0),
    stalled: during.filter(i => Math.abs(steps[i]) < 0.002).length,
    during: during.length,
    jerk: Math.max(...speeds.slice(1).map((speed, i) => Math.abs(speed - speeds[i]))),
  };
}, train);

/** One value at the centre, at full size, and a picture that no longer changes. */
const settled = async (page: Page, where: string): Promise<void> => {
  const pictures = await page.evaluate(async () => {
    const field = (window as unknown as Fixture).hours();
    const box = field.getBoundingClientRect();
    const seen: string[] = [];
    let off = NaN;
    let size = NaN;
    for (let i = 0; i < 20; i++) {
      await new Promise(done => requestAnimationFrame(done));
      const rows = [...field.querySelectorAll<HTMLElement>(".mtrl-scroll-field__item")];
      seen.push(rows.map(row => `${row.textContent}@${row.getBoundingClientRect().top.toFixed(1)}`).sort().join());
      const row = field.querySelector<HTMLElement>("[data-selected]")!;
      const rect = row.getBoundingClientRect();
      off = Math.abs(rect.top + rect.height / 2 - box.top - box.height / 2);
      const transform = getComputedStyle(row.firstElementChild!).transform;
      size = transform === "none" ? 1 : new DOMMatrixReadOnly(transform).a;
    }
    return { count: new Set(seen).size, off, size };
  });
  assert.ok(pictures.count === 1 && pictures.off < 1 && Math.abs(pictures.size - 1) < 0.01, `${where}: at rest ${JSON.stringify(pictures)}`);
};

const cases = async (name: string, page: Page): Promise<void> => {
  const make = (options: Record<string, unknown> = {}) => page.evaluate(options => (window as unknown as Fixture).make(options), options);
  const value = (): Promise<string> => page.evaluate(() => (window as unknown as Fixture).picker.getValue());
  const changes = (): Promise<string> => page.evaluate(() => (window as unknown as Fixture).changes.join());
  const rest = () => page.waitForTimeout(900);
  const check = async (what: string, run: () => Promise<void>): Promise<void> => {
    checks++;
    try { await run(); } catch (error) { failures.push(`${name}: ${what}: ${(error as Error).message.split("\n")[0]}`); }
  };
  const frames = (count: number, deltaY: number) => page.evaluate(async ({ count, deltaY }) => {
    for (let i = 0; i < count; i++) {
      (window as unknown as Fixture).wheel({ deltaY }, -3 * deltaY);
      await new Promise(done => requestAnimationFrame(done));
    }
  }, { count, deltaY });

  // The scroll field's M3 tokens, each pinned to its scroll-fields or
  // time-pickers specification value (2026-11-19).
  await check("the scroll field tokens", async () => {
    await make();
    await page.waitForTimeout(300);
    const tokens = await page.evaluate(() => {
      const field = document.querySelector<HTMLElement>(".mtrl-time-picker__scroll-field")!;
      const style = getComputedStyle(field);
      const label = (selector: string) => {
        const made = getComputedStyle(field.querySelector(selector)!);
        return { fontSize: made.fontSize, lineHeight: made.lineHeight, letterSpacing: made.letterSpacing };
      };
      const selected = label(".mtrl-scroll-field__item[data-selected] > .mtrl-scroll-field__label");
      const unselected = label(".mtrl-scroll-field__item:not([data-selected]) > .mtrl-scroll-field__label");
      const item = field.querySelector<HTMLElement>(".mtrl-scroll-field__item")!.getBoundingClientRect();
      // container-{3,4}-digits.min-width, measured on the field the picker
      // renders: the renderer marks the widest value's digit count on this
      // element, so the token must hold here, not on a detached probe.
      const width = (element: HTMLElement, digits: string): string => {
        const before = element.getAttribute("data-digits");
        element.setAttribute("data-digits", digits);
        const made = getComputedStyle(element).minWidth;
        if (before === null) element.removeAttribute("data-digits");
        else element.setAttribute("data-digits", before);
        return made;
      };
      const container = field.querySelector<HTMLElement>(".mtrl-scroll-field__container")!;
      container.focus();
      const focused = getComputedStyle(container).getPropertyValue("--mtrl-time-picker-layer").trim();
      container.blur();
      container.setAttribute("aria-disabled", "true");
      const disabled = getComputedStyle(container).opacity;
      container.removeAttribute("aria-disabled");
      return { selected, unselected, itemHeight: item.height, pitch: style.getPropertyValue("--mtrl-time-picker-pitch").trim(),
        gap: style.getPropertyValue("--mtrl-time-picker-item-gap").trim(), focused, disabled,
        width3: width(field, "3"), width4: width(field, "4"), digits: field.getAttribute("data-digits") };
    });
    assert.deepEqual(tokens.selected, { fontSize: "57px", lineHeight: "64px", letterSpacing: "-0.25px" },
      `selected label-text.type (57sp/64dp, ExpressiveDisplayLarge tracking -0.25px): ${JSON.stringify(tokens.selected)}`);
    assert.deepEqual(tokens.unselected, { fontSize: "45px", lineHeight: "52px", letterSpacing: "normal" },
      `unselected label-text.type (45sp/52dp, tracking 0): ${JSON.stringify(tokens.unselected)}`);
    assert.equal(Math.round(tokens.itemHeight), 36, `items.gap leaves 36 of the 60px inline pitch: ${JSON.stringify(tokens)}`);
    assert.equal(tokens.focused, "10%", `focused state-layer 0.10: ${JSON.stringify(tokens)}`);
    assert.equal(tokens.disabled, "0.38", `container disabled opacity 0.38: ${JSON.stringify(tokens)}`);
    assert.equal(tokens.width3, "120px", `container-3-digits min-width 120dp on the inline field: ${JSON.stringify(tokens)}`);
    assert.equal(tokens.width4, "186px", `container-4-digits min-width 186dp on the inline field: ${JSON.stringify(tokens)}`);

    // The same token on the modal's own field, opened the way a consumer opens it.
    await page.evaluate(async () => {
      const w = window as unknown as Fixture;
      await w.make({ inline: false });
      w.picker.open();
    });
    await page.waitForTimeout(400);
    const dialog = await page.evaluate(() => {
      const w = window as unknown as Fixture;
      const field = document.querySelector<HTMLElement>(".mtrl-time-picker__dialog[open] .mtrl-time-picker__scroll-field");
      if (!field) return null;
      const width = (digits: string): string => {
        field.setAttribute("data-digits", digits);
        return getComputedStyle(field).minWidth;
      };
      const width3 = width("3");
      const width4 = width("4");
      w.picker.destroy();
      return { width3, width4 };
    });
    assert.ok(dialog, "the modal scroll picker opens a field to measure");
    assert.equal(dialog!.width3, "120px", `container-3-digits min-width 120dp on the dialog field: ${JSON.stringify(dialog)}`);
    assert.equal(dialog!.width4, "186px", `container-4-digits min-width 186dp on the dialog field: ${JSON.stringify(dialog)}`);
  });

  await check("the first layout and what moves the field keep the value", async () => {
    const still = async (where: string) => {
      await page.waitForTimeout(300);
      const got = await page.evaluate(() => [...document.querySelectorAll("[role=spinbutton]")].map(field => {
        const box = field.getBoundingClientRect();
        return [...field.querySelectorAll(".mtrl-scroll-field__item")].find(row => {
          const rect = row.getBoundingClientRect();
          return Math.abs(rect.top + rect.height / 2 - box.top - box.height / 2) < 1;
        })?.textContent;
      }).join(":"));
      assert.equal(`${got} ${await value()} ${await changes()}`, "07:46 07:46 ", where);
    };
    await make();
    await still("created");
    await page.evaluate(() => { document.getElementById("a")!.style.display = "none"; });
    await page.waitForTimeout(60);
    await page.evaluate(() => { document.getElementById("a")!.style.display = ""; });
    await still("hidden and shown");
    await page.evaluate(() => { document.body.style.zoom = "0.75"; });
    await still("zoomed");
    await page.evaluate(() => { document.body.style.zoom = ""; document.body.append(document.getElementById("a")!); });
    await still("moved in the page");
    await page.evaluate(() => { document.body.prepend(document.getElementById("a")!); });
  });

  await check("five rows a field", async () => {
    await make();
    assert.deepEqual(await page.evaluate(() => [...document.querySelectorAll("[role=spinbutton]")].map(field => field.querySelectorAll(".mtrl-scroll-field__item").length)), [5, 5]);
  });

  const step = 4.000244140625;
  const repeat = (count: number, event: Train[number]): Train => Array.from({ length: count }, () => event);
  const trains: Array<[string, Train, number]> = [
    ["one slow click", [[step, -3 * step, 0, 0]], 1],
    ["four slow clicks", repeat(4, [step, -3 * step, 0, 180]), 4],
    ["ten clicks of 120ths", repeat(10, [100, -120, 0, 60]), 10],
    ["sixteen clicks, one a frame", repeat(16, [100, -120, 0, 16]), 16],
    ["eight clicks in lines", repeat(8, [3, -360, 1, 50]), 8],
    ["ten clicks up", repeat(10, [-100, 120, 0, 60]), -10],
  ];
  for (const [what, train, moved] of trains) {
    await check(what, async () => {
      const got = await turn(page, train);
      assert.equal(Math.round(got.moved * 100) / 100, moved, `moved ${JSON.stringify(got)}`);
      if (moved > 0) assert.ok(got.back < 0.01, `goes back ${JSON.stringify(got)}`);
      // A frame or two without a movement is the page's own; standing still is not.
      assert.ok(got.stalled <= Math.max(1, got.during * 0.1), `stands still ${JSON.stringify(got)}`);
      await settled(page, what);
      assert.ok((await changes()).split(",").filter(Boolean).length <= 1, `changes ${await changes()}`);
    });
  }

  await check("a trackpad's distance is followed, with one change", async () => {
    await make();
    await frames(20, 6);
    await rest();
    assert.equal(`${await value()} ${await changes()}`, "09:46 09:46");
    await settled(page, "trackpad");
  });
  await check("a small touch of it comes back", async () => {
    await make();
    await frames(4, 3);
    await rest();
    assert.equal(`${await value()} ${await changes()}`, "07:46 ");
  });
  await check("zoom, sideways and a disabled field leave the wheel to the page", async () => {
    await make();
    assert.deepEqual(await page.evaluate(() => {
      const w = window as unknown as Fixture;
      return [w.wheel({ deltaY: 10, ctrlKey: true }), w.wheel({ deltaX: 30, deltaY: 4 }), w.wheel({ deltaY: 10 }, -30)];
    }), [false, false, true]);
    await rest();
    await make({ disabled: true });
    assert.equal(await page.evaluate(() => (window as unknown as Fixture).wheel({ deltaY: 60 }, -180)), false);
    await rest();
    assert.equal(await value(), "07:46");
  });

  const box = (await page.locator(".mtrl-time-picker__hours").boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await check("a real wheel moves the value, not the page", async () => {
    await make();
    await page.mouse.move(x, y);
    await page.mouse.wheel(0, 130);
    await rest();
    assert.notEqual(await value(), "07:46");
    assert.equal(await page.evaluate(() => scrollY), 0);
  });
  await check("a drag of a row, held and let go, is one value", async () => {
    await make();
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 64, { steps: 8 });
    await page.waitForTimeout(200);
    await page.mouse.up();
    await rest();
    assert.equal(`${await value()} ${await changes()}`, "08:46 08:46");
    await settled(page, "drag");
  });
  await check("a throw goes on and lands on a value", async () => {
    await make();
    await page.mouse.move(x, y + 40);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) { await page.mouse.move(x, y + 40 - i * 13); await page.waitForTimeout(12); }
    await page.mouse.up();
    await rest();
    const [hour] = (await value()).split(":").map(Number);
    assert.ok(hour >= 9 || hour === 0 || hour < 7, `landed on ${await value()}`);
    await settled(page, "throw");
  });
  await check("a click on the value below picks it; a press on a moving field only stops it", async () => {
    await make();
    await page.mouse.click(x, box.y + box.height - 8);
    await rest();
    assert.equal(await value(), "08:46");
    await make();
    await page.evaluate(() => { const w = window as unknown as Fixture; for (let i = 0; i < 6; i++) w.wheel({ deltaY: 100 }, -120); });
    await page.waitForTimeout(90);
    await page.mouse.move(x, box.y + box.height - 8);
    await page.mouse.down();
    const held = await page.evaluate(() => (window as unknown as Fixture).position());
    await page.waitForTimeout(150);
    assert.equal(await page.evaluate(() => (window as unknown as Fixture).position()), held, "held still");
    await page.mouse.up();
    await rest();
    assert.equal(Number((await value()).split(":")[0]) % 12, Math.round(held) % 12);
  });
  const pointer = (sequence: Array<[string, number, number?]>, init: { isPrimary?: boolean; pointerId?: number } = {}) => page.evaluate(async ({ sequence, init }) => {
    for (const [type, at, wait = 16] of sequence) {
      (window as unknown as Fixture).list().dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 5, isPrimary: true, pointerType: "touch", button: 0, clientX: 100, clientY: 100 + at, ...init }));
      await new Promise(done => setTimeout(done, wait));
    }
  }, { sequence, init });
  await check("a cancelled touch lands; a second finger does nothing", async () => {
    await make();
    await pointer([["pointerdown", 0], ["pointermove", -30], ["pointermove", -68, 200], ["pointercancel", -68]]);
    await rest();
    assert.equal(await value(), "08:46");
    await make();
    await pointer([["pointerdown", 0], ["pointermove", -90], ["pointerup", -90]], { isPrimary: false, pointerId: 6 });
    await rest();
    assert.equal(await value(), "07:46");
  });
  await check("a touch the system took without a word gives way to the next one", async () => {
    for (const taken of [[["pointerdown", 0]], [["pointerdown", 0], ["pointermove", -30], ["pointermove", -68]]] as Array<Array<[string, number]>>) {
      await make();
      await pointer(taken);
      await page.waitForTimeout(150);
      await pointer([["pointerdown", 0], ["pointermove", -30], ["pointermove", -78], ["pointermove", -78, 200], ["pointerup", -78]], { pointerId: 9 });
      // What is left of the first comes too late.
      await pointer([["pointermove", -300], ["pointerup", -300]]);
      await rest();
      const start = taken.length > 1 ? 8 : 7;
      const hour = Number((await value()).split(":")[0]);
      assert.ok(hour === start + 1 || hour === start + 2, `after ${taken.length} events ${await value()}`);
      await settled(page, "after a taken touch");
    }
    await make();
    await pointer([["pointerdown", 0], ["pointermove", -30], ["pointermove", -60]]);
    await pointer([["pointerdown", 0], ["pointerup", 0]], { pointerId: 9 });
    await rest();
    await settled(page, "a tap after a taken drag");
    assert.equal(await page.evaluate(() => document.querySelector("[data-dragging]")), null);
  });
  await check("a fast touch is a throw; touch-action leaves sideways and pinch to the page", async () => {
    await make();
    await pointer([["pointerdown", 0], ["pointermove", -30], ["pointermove", -60], ["pointermove", -90], ["pointermove", -120], ["pointerup", -120, 0]]);
    await page.waitForFunction(() => (window as unknown as Fixture).changes.length, null, { timeout: 3000 });
    const [hour] = (await value()).split(":").map(Number);
    assert.ok(hour > 9 || hour < 7, `landed on ${await value()}`);
    assert.equal(await page.evaluate(() => getComputedStyle((window as unknown as Fixture).list()).touchAction), "pan-x pinch-zoom");
  });
  await check("out of reach comes back inside the limits", async () => {
    await make({ minTime: "09:00", maxTime: "11:30", value: "10:00" });
    await frames(30, 12);
    await rest();
    await rest();
    assert.match(await value(), /^(09|10|11):/);
  });
  // Two frames into a movement of the hours from 07:46 to 12:46.
  const moving = (options: Record<string, unknown> = {}, then: string = "") => page.evaluate(async ({ options, then }) => {
    const w = window as unknown as Fixture & { picker: Record<string, (value?: string) => void> };
    await w.make(options);
    const events: string[] = [];
    (w.picker as unknown as { on: (name: string, run: (event: { value: string }) => void) => void }).on("input", event => events.push(event.value));
    await new Promise(done => setTimeout(done, 100));
    for (let i = 0; i < 5; i++) w.wheel({ deltaY: 100 }, -120);
    for (let i = 0; i < 4; i++) await new Promise(done => requestAnimationFrame(done));
    events.length = 0;
    const [method, value] = then.split(" ");
    if (method === "toggle") document.querySelector<HTMLElement>(".mtrl-time-picker__toggle-type")!.click();
    else if (method === "remove") (w.picker as unknown as { element: HTMLElement }).element.remove();
    else if (method) w.picker[method](value);
    const after = events.length;
    await new Promise(done => setTimeout(done, 1000));
    return { value: w.picker.getValue() as unknown as string, changes: w.changes.join(), later: events.length - after };
  }, { options, then });
  await check("what an app does during a movement ends it, and nothing comes after", async () => {
    assert.deepEqual(await moving({}, "setValue 18:45"), { value: "18:45", changes: "", later: 0 }, "setValue");
    assert.deepEqual(await moving({}, "setValue 07:46"), { value: "07:46", changes: "", later: 0 }, "setValue to the value it had, as a form's reset");
    assert.deepEqual(await moving({}, "setType input"), { value: "07:46", changes: "", later: 0 }, "setType");
    assert.deepEqual(await moving({}, "setFormat 24h"), { value: "07:46", changes: "", later: 0 }, "setFormat");
    assert.deepEqual(await moving({}, "disable"), { value: "07:46", changes: "", later: 0 }, "disable");
    assert.deepEqual(await moving({}, "destroy"), { value: "07:46", changes: "", later: 0 }, "destroy");
    assert.deepEqual(await moving({}, "remove"), { value: "07:46", changes: "", later: 0 }, "the element removed");
    // Put back, it shows its value.
    assert.deepEqual(await page.evaluate(async () => {
      const w = window as unknown as Fixture & { picker: { element: HTMLElement } };
      document.getElementById("a")!.append(w.picker.element);
      await new Promise(done => setTimeout(done, 200));
      return [w.position(), w.hours().querySelector("[role=spinbutton]")!.getAttribute("aria-valuenow")];
    }), [7, "7"], "put back");
  });
  await check("a drag that is ended leaves nothing behind", async () => {
    await make();
    await page.evaluate(() => {
      const w = window as unknown as Fixture & { left: number };
      const target = w.hours().querySelector<HTMLElement>(".mtrl-scroll-field__container")!;
      w.left = 0;
      const [add, remove] = [target.addEventListener.bind(target), target.removeEventListener.bind(target)];
      target.addEventListener("pointerdown", event => { (window as unknown as { held: number }).held = event.pointerId; });
      const tracked = new Map<string, Set<EventListenerOrEventListenerObject>>();
      target.addEventListener = ((...args: Parameters<typeof add>) => {
        const [type, listener] = args;
        let set = tracked.get(type);
        if (!set) tracked.set(type, set = new Set());
        if (!set.has(listener)) { set.add(listener); w.left++; }
        add(...args);
      }) as typeof add;
      target.removeEventListener = ((...args: Parameters<typeof remove>) => {
        const [type, listener] = args;
        if (tracked.get(type)?.delete(listener)) w.left--;
        remove(...args);
      }) as typeof remove;
    });
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 70, { steps: 5 });
    // A touch meanwhile is another kind of pointer, and primary too.
    const id = await page.evaluate(() => (window as unknown as { held: number }).held);
    await pointer([["pointerdown", 0], ["pointerup", 0]], { pointerId: id });
    assert.ok(await page.evaluate(() => document.querySelector("[data-dragging]") !== null), "the drag goes on");
    const left = await page.evaluate(() => {
      const w = window as unknown as Fixture & { left: number; picker: { destroy: () => void } };
      const during = w.left;
      w.picker.destroy();
      return [during, w.left];
    });
    await page.mouse.up();
    assert.deepEqual(left, [4, 0]);
  });
  await check("a picker removed while it is held, and put back, works again", async () => {
    await make();
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x, y - 70, { steps: 5 });
    await page.waitForTimeout(150);
    await page.evaluate(() => (window as unknown as { picker: { element: HTMLElement } }).picker.element.remove());
    await page.waitForTimeout(150);
    await page.mouse.up();
    await page.waitForTimeout(150);
    await page.evaluate(() => document.getElementById("a")!.append((window as unknown as { picker: { element: HTMLElement } }).picker.element));
    assert.deepEqual(await page.evaluate(() => [document.querySelector("[data-dragging]"), (window as unknown as Fixture).position()]), [null, 7]);
    await page.locator(".mtrl-time-picker__hours [role=spinbutton]").focus();
    await page.keyboard.press("ArrowDown");
    await rest();
    assert.equal(`${await value()} ${await changes()}`, "08:46 08:46");
  });
  await check("hour, minutes and seconds fit a 320 px page without overlapping", async () => {
    for (const type of ["scroll", "input"]) {
      await make({ type, showSeconds: true });
      const over = await page.evaluate(() => {
        const host = document.getElementById("a")!;
        host.style.width = "304px";
        const boxes = [...document.querySelectorAll(".mtrl-time-picker__hours, .mtrl-time-picker__minutes, .mtrl-time-picker__seconds, .mtrl-time-picker__side")].map(item => item.getBoundingClientRect());
        const inside = host.getBoundingClientRect();
        host.style.width = "280px";
        return [...boxes.slice(1).map((box, i) => boxes[i].right - box.left), boxes[boxes.length - 1].right - inside.right];
      });
      assert.ok(over.every(by => by <= 0.5), `${type} ${JSON.stringify(over)}`);
    }
  });
  await check("a person's keyboard button takes the value the field goes to", async () => {
    assert.deepEqual(await moving({}, "toggle"), { value: "00:46", changes: "00:46", later: 0 });
  });
  await check("in a dialog OK takes it too, Cancel and close do not", async () => {
    const dialog = (then: string) => page.evaluate(async (then) => {
      const w = window as unknown as Fixture & { picker: { open: () => void; close: () => void; getValue: () => string } };
      await w.make({ inline: false });
      w.picker.open();
      await new Promise(done => setTimeout(done, 400));
      for (let i = 0; i < 5; i++) w.wheel({ deltaY: 100 }, -120);
      for (let i = 0; i < 4; i++) await new Promise(done => requestAnimationFrame(done));
      if (then === "close") w.picker.close();
      else document.querySelector<HTMLElement>(`.mtrl-time-picker__${then}`)!.click();
      await new Promise(done => setTimeout(done, 1000));
      return `${w.picker.getValue()} ${w.changes.join()}`;
    }, then);
    assert.deepEqual([await dialog("confirm"), await dialog("cancel"), await dialog("close")], ["00:46 00:46", "07:46 ", "07:46 "]);
  });
  await check("in a 320 px dialog the fields keep the padding, and two digits fit", async () => {
    const size = page.viewportSize()!;
    await page.setViewportSize({ width: 320, height: 640 });
    for (const options of [{}, { showSeconds: true }, { format: "24h" }]) for (const toggle of [false, true]) {
      const bad = await page.evaluate(async ({ options, toggle }) => {
        const w = window as unknown as Fixture & { picker: { open: () => void; close: () => void } };
        await w.make({ inline: false, value: "10:48:58", ...options });
        w.picker.open();
        await new Promise(done => setTimeout(done, 500));
        const dialog = document.querySelector("dialog[open]")!;
        if (toggle) dialog.querySelector<HTMLElement>(".mtrl-time-picker__toggle-type")!.click();
        await new Promise(done => setTimeout(done, 200));
        const box = dialog.getBoundingClientRect();
        const fields = [...dialog.querySelectorAll<HTMLElement>(".mtrl-time-picker__hours, .mtrl-time-picker__minutes, .mtrl-time-picker__seconds")];
        const cells = [...fields, ...dialog.querySelectorAll<HTMLElement>(".mtrl-time-picker__period")].map(cell => cell.getBoundingClientRect()).filter(cell => cell.width);
        const digits = fields.map(field => {
          const label = field.querySelector("[data-selected] .mtrl-scroll-field__label");
          if (!label) return (field as HTMLInputElement).scrollWidth - field.clientWidth;
          const range = document.createRange();
          range.selectNodeContents(label);
          return range.getBoundingClientRect().width - field.clientWidth;
        });
        w.picker.close();
        const left = Math.min(...cells.map(cell => cell.left)) - box.left;
        const right = box.right - Math.max(...cells.map(cell => cell.right));
        return left < 11.5 || right < 11.5 || box.left < 15.5 || digits.some(by => by > 0) ? [left, right, box.left, ...digits].map(n => n.toFixed(1)).join() : "";
      }, { options, toggle });
      assert.equal(bad, "", `${JSON.stringify(options)} ${toggle ? "input" : "scroll"}`);
    }
    await page.setViewportSize(size);
  });
  await check("in a dialog every button is 48 px", async () => {
    const small = await page.evaluate(async () => {
      const w = window as unknown as Fixture & { picker: { open: () => void; close: () => void } };
      await w.make({ inline: false });
      w.picker.open();
      // The layout's size: the dialog opens scaled.
      const boxes = ["cancel", "confirm", "toggle-type"].map(part => {
        const button = document.querySelector<HTMLElement>(`.mtrl-time-picker__${part}`)!;
        return [part, button.offsetWidth, button.offsetHeight] as const;
      });
      w.picker.close();
      return boxes.filter(([, width, height]) => width < 48 || height < 48).map(String);
    });
    assert.deepEqual(small, []);
  });
  await check("two fields moving are one change", async () => {
    assert.deepEqual(await page.evaluate(async () => {
      const w = window as unknown as Fixture;
      await w.make();
      await new Promise(done => setTimeout(done, 100));
      for (const unit of ["hours", "minutes"]) {
        const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaY: 100 });
        Object.defineProperty(event, "wheelDeltaY", { value: -120 });
        document.querySelector(`.mtrl-time-picker__${unit} .mtrl-scroll-field__list`)!.dispatchEvent(event);
        await new Promise(done => setTimeout(done, 60));
      }
      await new Promise(done => setTimeout(done, 1200));
      return w.changes;
    }), ["08:47"]);
  });
  await check("with reduced motion a key lands at once", async () => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await make();
    await page.locator(".mtrl-time-picker__hours [role=spinbutton]").focus();
    await page.keyboard.press("ArrowDown");
    const at = await page.evaluate(() => (window as unknown as Fixture).position());
    await page.emulateMedia({ reducedMotion: null });
    assert.equal(`${at} ${await value()}`, "8 08:46");
  });
  await check("under CSS zoom a row is a row", async () => {
    await page.evaluate(() => { document.body.style.zoom = "0.75"; });
    await make();
    const zoomed = (await page.locator(".mtrl-time-picker__hours").boundingBox())!;
    await page.mouse.move(zoomed.x + 30, zoomed.y + zoomed.height / 2);
    await page.mouse.down();
    await page.mouse.move(zoomed.x + 30, zoomed.y + zoomed.height / 2 - 49, { steps: 8 });
    await page.waitForTimeout(200);
    await page.mouse.up();
    await rest();
    await page.evaluate(() => { document.body.style.zoom = ""; });
    assert.equal(await value(), "08:46");
  });
};

/** What Chromium paints while the page is busy: the dark pixels of each frame of the hours. */
const painted = async (browser: Browser): Promise<void> => {
  const context = await browser.newContext({ viewport: { width: 400, height: 300 } });
  const page = await context.newPage();
  const eye = await context.newPage();
  await page.goto(`http://localhost:${server.port}/`);
  await page.bringToFront();
  await page.waitForFunction(() => (window as unknown as Fixture).ready);
  await page.waitForTimeout(300);
  const box = (await page.locator(".mtrl-time-picker__hours").boundingBox())!;
  const client = await context.newCDPSession(page);
  const shots: string[] = [];
  client.on("Page.screencastFrame", frame => {
    shots.push(frame.data);
    client.send("Page.screencastFrameAck", { sessionId: frame.sessionId }).catch(() => {});
  });
  await page.evaluate(() => { setInterval(() => { const start = performance.now(); while (performance.now() - start < 80); }, 100); });
  await client.send("Page.startScreencast", { format: "png", everyNthFrame: 1 });
  for (const way of [-1, 1]) {
    await client.send("Input.synthesizeScrollGesture", { x: box.x + box.width / 2, y: box.y + box.height / 2, yDistance: way * 3000, speed: 8000, gestureSourceType: "mouse" });
  }
  await page.waitForTimeout(500);
  await client.send("Page.stopScreencast");
  const dark = await eye.evaluate(async ({ shots, box }) => {
    const counts: number[] = [];
    for (const shot of shots) {
      const image = new Image();
      image.src = `data:image/png;base64,${shot}`;
      await image.decode();
      const canvas = document.createElement("canvas");
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext("2d")!;
      context.drawImage(image, 0, 0);
      const scale = image.width / 400;
      const { data } = context.getImageData((box.x + 8) * scale, (box.y + 4) * scale, (box.width - 16) * scale, (box.height - 8) * scale);
      let count = 0;
      for (let i = 0; i < data.length; i += 4) if (data[i] < 170) count++;
      counts.push(count);
    }
    return counts;
  }, { shots, box });
  checks++;
  const blank = dark.filter(count => count < 150).length;
  if (dark.length < 10 || blank) failures.push(`chromium: painted frames while busy: ${blank} of ${dark.length} show no value`);
  await context.close();
};

// The script ran in all three engines (package.json sets no BROWSER).
engines("chromium", "firefox", "webkit");

test.beforeAll(async () => {
  server = Bun.serve({
    port: 0,
    async fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/") return new Response(html, { headers: { "content-type": "text/html" } });
      if (path === "/deferred") return new Response(deferredHtml, { headers: { "content-type": "text/html" } });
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

test("timepicker scroll", async ({ launchBrowser, browserName: name }) => {
  const browser = await launchBrowser();
  const page = await browser.newPage({ viewport: { width: 400, height: 500 } });
  page.on("pageerror", error => failures.push(`${name}: ${error.message}`));
  await page.goto(`http://localhost:${server.port}/`);
  await page.waitForFunction(() => (window as unknown as Fixture).ready);
  await page.waitForTimeout(300);
  await cases(name, page);
  if (name === "chromium") await painted(browser);
  await browser.close();
  if (failures.length) {
    console.error(failures.join("\n"));
    console.error(`${failures.length} of ${checks} checks failed`);
    throw new Error(`${failures.join("\n")}\n${failures.length} of ${checks} checks failed`);
  }
  console.log(`timepicker-scroll: ${checks} checks pass`);
});

type DeferredPicker = {
  element: HTMLElement;
  dialogElement: HTMLDialogElement;
  open: () => unknown;
  getValue: () => string;
  destroy: () => void;
};

type DeferredWindow = {
  createTimePicker: (config: Record<string, unknown>) => DeferredPicker;
  picker?: DeferredPicker;
  focusLog?: Array<{ tag: string; className: string; role: string | null; type: string | null }>;
  ready?: boolean;
};

test("timepicker scroll deferred loading", async ({ launchBrowser, browserName: name }) => {
  const browser = await launchBrowser();
  const failures: string[] = [];
  const pageErrors: string[] = [];
  let checks = 0;
  const check = async (label: string, run: () => Promise<void>) => {
    checks++;
    try {
      await run();
    } catch (error) {
      failures.push(`${name}: ${label}: ${(error as Error).message.split("\n")[0]}`);
    }
  };
  const newPage = async (mode: { delayMs?: number; fail?: boolean } = {}) => {
    const page = await browser.newPage({ viewport: { width: 480, height: 640 } });
    page.on("pageerror", error => pageErrors.push(`${name}: ${error.message}`));
    await page.route("**/dist/components/timepicker/scroll-runtime.js", async route => {
      if (mode.fail) {
        await route.fulfill({ status: 500, contentType: "text/javascript", body: "throw new Error('scroll runtime unavailable');" });
        return;
      }
      if (mode.delayMs) await new Promise(resolve => setTimeout(resolve, mode.delayMs));
      await route.continue();
    });
    await page.goto(`http://localhost:${server.port}/deferred`);
    await page.waitForFunction(() => (window as unknown as DeferredWindow).ready === true);
    return page;
  };

  await check("dialog opened during the load ends on the hour field once", async () => {
    const page = await newPage({ delayMs: 500 });
    try {
      await page.evaluate(() => {
        const w = window as unknown as DeferredWindow;
        w.focusLog = [];
        document.addEventListener("focusin", event => {
          const el = event.target as HTMLElement;
          w.focusLog!.push({
            tag: el.tagName,
            className: typeof el.className === "string" ? el.className : "",
            role: el.getAttribute("role"),
            type: el.getAttribute("data-type"),
          });
        }, true);
        const picker = w.createTimePicker({ type: "scroll", value: "07:46" });
        document.body.append(picker.element);
        w.picker = picker;
        picker.open();
      });
      await page.waitForFunction(() => document.querySelectorAll('[role="spinbutton"]').length >= 2);
      const state = await page.evaluate(() => {
        const w = window as unknown as DeferredWindow;
        const active = document.activeElement as HTMLElement | null;
        const hour = document.querySelector('.mtrl-time-picker__hours [role="spinbutton"]');
        return {
          hourFocused: active === hour,
          activeClass: typeof active?.className === "string" ? active.className : active?.tagName ?? "",
          focusLog: w.focusLog ?? [],
        };
      });
      const earlyControls = state.focusLog.filter(entry =>
        entry.className.includes("mtrl-time-picker__toggle-type") ||
        entry.className.includes("mtrl-time-picker__period-") ||
        entry.className.includes("mtrl-time-picker__cancel") ||
        entry.className.includes("mtrl-time-picker__confirm"));
      const hourFocus = state.focusLog.filter(entry => entry.role === "spinbutton" && entry.type === "hour");
      assert.ok(state.hourFocused, `expected the hour spinbutton to have focus, got ${state.activeClass}`);
      assert.deepEqual(earlyControls, [], `focus landed on a control before the fields arrived: ${JSON.stringify(state.focusLog)}`);
      assert.equal(hourFocus.length, 1, `expected one hour focus announcement, got ${JSON.stringify(hourFocus)}`);
    } finally {
      await page.close();
    }
  });

  await check("focus moved to Cancel, OK, AM/PM or the toggle stays there across arrival", async () => {
    const targets = [
      ["Cancel", ".mtrl-time-picker__cancel"],
      ["OK", ".mtrl-time-picker__confirm"],
      ["AM", ".mtrl-time-picker__period-am"],
      ["toggle", ".mtrl-time-picker__toggle-type"],
    ] as const;
    const wrong: string[] = [];
    for (const [label, selector] of targets) {
      const page = await newPage({ delayMs: 500 });
      try {
        const before = await page.evaluate((selector) => {
          const w = window as unknown as DeferredWindow;
          const picker = w.createTimePicker({ type: "scroll", value: "07:46" });
          document.body.append(picker.element);
          w.picker = picker;
          picker.open();
          const target = picker.element.querySelector<HTMLElement>(selector);
          target?.focus();
          return { focused: target !== null && document.activeElement === target };
        }, selector);
        if (!before.focused) {
          wrong.push(`${label}: could not focus the target before arrival`);
          continue;
        }
        await page.waitForFunction(() => document.querySelectorAll('[role="spinbutton"]').length >= 2);
        const after = await page.evaluate((selector) => {
          const w = window as unknown as DeferredWindow;
          const target = w.picker?.element.querySelector<HTMLElement>(selector);
          const active = document.activeElement as HTMLElement | null;
          return {
            focused: target !== null && active === target,
            active: typeof active?.className === "string" ? active.className : active?.tagName ?? "",
          };
        }, selector);
        if (!after.focused) wrong.push(`${label}: focus moved to ${after.active}`);
      } finally {
        await page.close();
      }
    }
    assert.deepEqual(wrong, [], wrong.join("; "));
  });

  await check("inline scroll picker keeps focus across the runtime arrival", async () => {
    const targets = [
      ["toggle", ".mtrl-time-picker__toggle-type"],
      ["AM", ".mtrl-time-picker__period-am"],
    ] as const;
    const wrong: string[] = [];
    for (const [label, selector] of targets) {
      const page = await newPage({ delayMs: 500 });
      try {
        const before = await page.evaluate((selector) => {
          const w = window as unknown as DeferredWindow;
          const picker = w.createTimePicker({ type: "scroll", inline: true, value: "07:46" });
          document.body.append(picker.element);
          w.picker = picker;
          const target = picker.element.querySelector<HTMLElement>(selector);
          target?.focus();
          return { focused: target !== null && document.activeElement === target };
        }, selector);
        if (!before.focused) {
          wrong.push(`${label}: could not focus the target before arrival`);
          continue;
        }
        await page.waitForFunction(() => document.querySelectorAll('[role="spinbutton"]').length >= 2);
        const after = await page.evaluate((selector) => {
          const w = window as unknown as DeferredWindow;
          const target = w.picker?.element.querySelector<HTMLElement>(selector);
          const active = document.activeElement as HTMLElement | null;
          return {
            focused: target !== null && active === target,
            active: typeof active?.className === "string" ? active.className : active?.tagName ?? "",
          };
        }, selector);
        if (!after.focused) wrong.push(`${label}: focus moved to ${after.active}`);
      } finally {
        await page.close();
      }
    }
    assert.deepEqual(wrong, [], wrong.join("; "));
  });

  await check("failed runtime load falls back to a usable picker", async () => {
    const page = await newPage({ fail: true });
    try {
      await page.evaluate(() => {
        const w = window as unknown as DeferredWindow;
        const picker = w.createTimePicker({ type: "scroll", value: "07:46" });
        document.body.append(picker.element);
        w.picker = picker;
        picker.open();
      });
      let fallback = false;
      try {
        await page.waitForSelector('.mtrl-time-picker__dialog[open] .mtrl-time-picker__hours[type=text]', { timeout: 2500 });
        fallback = true;
      } catch {
        fallback = false;
      }
      assert.ok(fallback, "the failed scroll runtime did not fall back to text input fields");
      await page.locator('.mtrl-time-picker__hours[type=text]').fill("09");
      await page.locator('.mtrl-time-picker__confirm').click();
      const value = await page.evaluate(() => (window as unknown as DeferredWindow).picker?.getValue());
      assert.equal(value, "09:46");
    } finally {
      await page.close();
    }
    const inlinePage = await newPage({ fail: true });
    try {
      await inlinePage.evaluate(() => {
        const w = window as unknown as DeferredWindow;
        const picker = w.createTimePicker({ type: "scroll", inline: true, value: "07:46" });
        document.body.append(picker.element);
        w.picker = picker;
      });
      let inlineFallback = false;
      try {
        await inlinePage.waitForSelector('.mtrl-time-picker__hours[type=text]', { timeout: 2500 });
        inlineFallback = true;
      } catch {
        inlineFallback = false;
      }
      assert.ok(inlineFallback, "the failed inline scroll runtime did not fall back to text input fields");
      const value = await inlinePage.evaluate(() => {
        const w = window as unknown as DeferredWindow;
        const hour = w.picker?.element.querySelector<HTMLInputElement>('.mtrl-time-picker__hours[type=text]');
        if (!hour) return null;
        hour.value = "08";
        hour.dispatchEvent(new Event("input", { bubbles: true }));
        hour.dispatchEvent(new Event("change", { bubbles: true }));
        return w.picker?.getValue();
      });
      assert.equal(value, "08:46");
    } finally {
      await inlinePage.close();
    }
  });

  await browser.close();
  assert.deepEqual(pageErrors, []);
  if (failures.length) {
    console.error(failures.join("\n"));
    console.error(`${failures.length} of ${checks} deferred-loading checks failed`);
    throw new Error(`${failures.join("\n")}\n${failures.length} of ${checks} deferred-loading checks failed`);
  }
  console.log(`timepicker-scroll deferred loading: ${checks} checks pass`);
});
