// test/pages/components/carousel/engine-option/behaviour.ts
//
// The windowed engine under the hand, the wheel, the keys and the API.
//   ENGINES=chromium,firefox,webkit bun run test/pages/components/carousel/engine-option/behaviour.ts
// ROWS=keys runs the rows of the keys, the focus and right to left alone, which
// CI runs in every browser; SHARD=k/n every n-th row from the k-th, so that one
// browser's file splits across CI jobs.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { chromium, firefox, webkit, type Page } from "playwright";
import * as sass from "sass";
import { directionArmsPrelude, sassOptions } from "../../../../../scripts/build-styles";

const root = resolve(import.meta.dir, "../../../../..");
process.chdir(root);
const scratch = resolve(root, "tmp/carousel-engine");
// SOURCE is another commit's src, to see a case fail before its fix.
// The silent fault's guard is a getter on an older tree and a method here.
const source = resolve(process.env.SOURCE ?? "src");
await Bun.write(resolve(scratch, "behaviour-entry.ts"), `
  import { createCarousel } from "${source}/components/carousel/index";
  import { windowedEngine } from "${source}/components/carousel/windowed-engine";
  Object.assign(window, { createCarousel, windowedEngine });`);
// MUTATE puts a fault in: the cases on it must then fail.
//   unclamped   a release swings past the ends       ONLY=bounds:
//   nobuttons   a move with the button up drags on   ONLY=ends:
//   nodragstart a slide's content can be dragged     ONLY=ends:
//   eachdelta   a large free delta is dropped         ONLY="snap off:"
//   noglide     turns jump to the target        ONLY=touchpad:
//   silent      a swipe with snap off is not told     ONLY="a11y: a swipe"
//   snapalways  a release lands on a stop, snap off   ONLY="snap off:"
//   clicksoff   its 30 px deltas are clicks, snap off ONLY="snap off:"
//   nosnap      a release stops anywhere             ONLY=guideline:
//   mouselock   a mouse across is the page's         ONLY=flicks:
//   nothrow     a release has no speed               ONLY=flicks: and ONLY="hard fling"
//   manypages   a hero throw goes as far as it can   ONLY="hard fling"
//   tapgoes     a catching tap's focus moves the strip ONLY="catch: a finger"
const faults: Record<string, [file: RegExp, from: string, to: string]> = {
  unclamped: [/core\/scroll\/motion\.ts$/, "position = clamp(at);", "position = at;"],
  nobuttons: [/core\/scroll\/input\.ts$/, "(held ? options.onMove : leave)(event);", "options.onMove(event);"],
  nodragstart: [/core\/scroll\/viewport\.ts$/, "(e: DragEvent): void => e.preventDefault()", "(_: DragEvent): void => {}"],
  mouselock: [/core\/scroll\/viewport\.ts$/, "e.timeStamp, e.pointerType !== \"mouse\");", "e.timeStamp, true);"],
  nothrow: [/core\/scroll\/motion\.ts$/, "return Math.max(-MAX_VELOCITY, Math.min(MAX_VELOCITY, speed));", "return speed * 0;"],
  manypages: [/carousel\/engine\/scroll\.ts$/, "single ? 0 : flingDistance(speed)", "flingDistance(speed)"],
  tapgoes: [/core\/scroll\/viewport\.ts$/, "if (moving) options.onCatch(e);", ""],
  eachdelta: [/core\/scroll\/motion\.ts$/, "        position = clamp(position + delta);\n        options.onFrame();\n        return null;", "        if (Math.abs(delta) < 30) position = clamp(position + delta);\n        options.onFrame();\n        return null;"],
  noglide: [/core\/scroll\/engine\.ts$/, "motion.moveTo(stop, policy.rate);", "motion.jump(stop);"],
  silent: [/core\/scroll\/viewport\.ts$/, "if (core.pressed() || core.moving()) return;", "if (core.pressed() || core.moving() || options.viewport) return;"],
  snapalways: [/carousel\/engine\/scroll\.ts$/, "if (!snap) return null;", "if (false as boolean) return null;"],
  clicksoff: [/carousel\/engine\/scroll\.ts$/, "if (!snap) return null;", "if (!snap) return stops.nearest(position);"],
  nosnap: [/carousel\/engine\/scroll\.ts$/, "if (!snap) return null;", "if (true as boolean) return null;"],
};
const fault = process.env.MUTATE ? faults[process.env.MUTATE]! : null;
const output = await Bun.build({
  entrypoints: [resolve(scratch, "behaviour-entry.ts")], target: "browser", format: "esm",
  plugins: fault ? [{ name: "fault", setup(build) {
    build.onLoad({ filter: fault[0] }, async ({ path }) => {
      const text = await Bun.file(path).text();
      // A guard written core.pressed() misses an older SOURCE tree's core.pressed.
      let from = fault[1], to = fault[2];
      if (!text.includes(from) && from.includes("()")) {
        from = from.replaceAll("()", "");
        to = to.replaceAll("()", "");
      }
      const changed = text.replace(from, to);
      assert.notEqual(changed, text, "nothing to change");
      return { contents: changed, loader: "ts" };
    });
  } }] : [],
});
if (!output.success) throw new Error(String(output.logs));
const script = await output.outputs[0]!.text();
const css = sass.compileString(directionArmsPrelude() + (await Bun.file("src/styles/main.scss").text()), sassOptions()).css;

const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><link rel="stylesheet" href="/styles.css">
<body style="margin:0;padding:20px;height:3000px"><button id="before">Before</button><div id="host"></div><button id="after">After</button>
<script type="module">
await import("/carousel.js");
const host = document.querySelector("#host");
let carousel, strip, changes, samples, held, clicked, clicking, pressed = 1, lastX = 0, lastY = 0;
addEventListener("pointermove", (event) => { if (event.isTrusted) [pressed, lastX, lastY] = [event.pointerId, event.clientX, event.clientY]; }, true);
const bands = () => {
  const box = strip.getBoundingClientRect();
  return Object.fromEntries([...strip.querySelectorAll(".mtrl-carousel__item")].filter((item) => item.style.visibility !== "hidden").map((item) => {
    const rect = item.getBoundingClientRect();
    const scale = rect.width / item.offsetWidth;
    const raw = /^inset\\(([^)]+)\\)/.exec(item.style.clipPath)?.[1]?.split(/\\s+round\\s+/)[0]?.trim().split(/\\s+/) ?? [];
    const sides = raw.map((value) => (value.endsWith("%") ? 0 : parseFloat(value) || 0));
    const right = (sides.length === 1 ? sides[0] : sides[1] ?? 0) * scale;
    const left = (sides.length >= 4 ? sides[3] : sides.length === 1 ? sides[0] : sides[1] ?? 0) * scale;
    return [item.dataset.index, [rect.left - box.left + left, rect.right - box.left - right]];
  }));
};
const place = () => [...strip.querySelectorAll(".mtrl-carousel__item")].map((item) => item.dataset.index + item.style.transform + item.style.clipPath).join();
// Before the engine's own, which are on the window from the press: what is named here does not reach it, once.
const unseen = new Set();
for (const type of ["pointerup", "lostpointercapture"]) addEventListener(type, (event) => { if (unseen.delete(type)) event.stopImmediatePropagation(); }, true);
// What a real mouse delivers: its press, its moves and its lift, with their own times.
let stamps = [];
for (const type of ["pointerdown", "pointermove", "pointerup"]) addEventListener(type, (event) => {
  if (!event.isTrusted) return;
  if (type === "pointerdown") stamps = [];
  stamps.push([type, event.timeStamp, event.clientX, event.clientY, event.buttons]);
}, true);
// What a finger's press finds, and what its lift leaves before the focus that comes after it.
let finger = null;
addEventListener("pointerdown", (event) => {
  if (event.pointerType !== "touch") return;
  const shown = Object.entries(bands()).map(([index, [from]]) => [Math.abs(from - 16), Number(index)]).sort((a, b) => a[0] - b[0]);
  finger = { under: Number(event.target.closest(".mtrl-carousel__item")?.dataset.index ?? -1), lead: shown[0][1], going: carousel.getValue(), told: changes.length };
}, true);
// Refused: the strip was moving.
addEventListener("click", (event) => { const tap = finger; if (tap) setTimeout(() => { tap.refused ??= event.defaultPrevented; }); }, true);
addEventListener("mousedown", () => { if (finger && !finger.place) Object.assign(finger, { value: carousel.getValue(), place: place() }); }, true);
window.fixture = {
  stamps() { return stamps; },
  finger() { const out = finger; finger = null; return out; },
  unsee(...types) { types.forEach((type) => unseen.add(type)); },
  leftOver() { return [...unseen]; },
  async mount({ variant = "multi-browse", count = 40, width = 760, height = 240, rtl = false, zoom = 1, media = false, ...options } = {}) {
    carousel?.destroy();
    host.replaceChildren();
    host.style.cssText = "width:" + width + "px;height:" + height + "px;zoom:" + zoom;
    host.dir = rtl ? "rtl" : "ltr";
    const slides = Array.from({ length: count }, (_, i) => {
      const content = document.createElement("div");
      content.innerHTML = '<p style="height:60px;margin:0">' + (i + 1) + '</p><a href="#slide-' + i + '">Details</a> <input aria-label="Field ' + i + '" value="abc">';
      if (media) content.innerHTML = '<img alt="" width="120" height="90" src="/picture.svg" style="display:block"><p draggable="true" style="margin:0">A text that can be dragged</p><p style="margin:0">A text that can be selected</p>';
      return { title: "Slide " + (i + 1), content };
    });
    changes = [];
    carousel = window.createCarousel({ engine: window.windowedEngine, variant, slides, ...options });
    carousel.on("change", ({ value }) => changes.push(value));
    host.append(carousel.element);
    strip = carousel.element.querySelector(".mtrl-carousel__scroller");
    held = null;
    samples = null;
    const capture = strip.setPointerCapture;
    strip.setPointerCapture = function (id) { capture.call(this, id); held = id; };
    getSelection().removeAllRanges();
    location.hash = "";
    // A wheel of the case before can still be scrolling the page.
    for (let still = 0; still < 15; still++) {
      if (scrollY) { still = 0; scrollTo(0, 0); }
      await new Promise(requestAnimationFrame);
    }
    await this.rest();
  },
  async rest() {
    for (let last = null, still = 0; still < 8;) {
      await new Promise(requestAnimationFrame);
      const now = place();
      still = now === last ? still + 1 : 0;
      last = now;
    }
  },
  state() {
    const focused = document.activeElement?.closest(".mtrl-carousel__item");
    const { x, y, width, height } = strip.getBoundingClientRect();
    return { value: carousel.getValue(), changes: [...changes], bands: bands(), focused: focused ? Number(focused.dataset.index) : null,
      outside: document.activeElement?.id, mounted: carousel.slides.getElements().map((el) => Number(el.dataset.index)),
      hash: location.hash, pageY: scrollY, dragging: carousel.element.dataset.dragging ?? null, place: place(),
      box: { x, y, width, height }, held: held !== null && strip.hasPointerCapture(held), selection: String(getSelection()),
      inner: [strip.scrollLeft, strip.scrollTop, carousel.element.scrollLeft] };
  },
  blockInsets() {
    const rootBox = carousel.element.getBoundingClientRect();
    const itemBox = strip.querySelector(".mtrl-carousel__item").getBoundingClientRect();
    return [itemBox.top - rootBox.top, rootBox.bottom - itemBox.bottom];
  },
  reset() { changes.length = 0; },
  // Every painted frame of a strip: no slide twice, no hole, and the DOM in the strip's order.
  seams(gap = 8) {
    samples = { faults: [], frames: 0, seen: [] };
    const tick = () => {
      if (!samples) return;
      samples.frames++;
      const limit = strip.getBoundingClientRect().width, rtl = host.dir === "rtl";
      const items = [...strip.querySelectorAll(".mtrl-carousel__item")];
      const ids = items.map((item) => item.dataset.index);
      if (new Set(ids).size !== ids.length) samples.faults.push("twice: " + ids);
      const all = bands();
      const style = getComputedStyle(strip);
      const padStart = parseFloat(style.paddingLeft) || 0;
      const padEnd = parseFloat(style.paddingRight) || 0;
      const shown = ids.filter((id) => all[id] && all[id][1] > padStart + 0.5 && all[id][0] < limit - padEnd - 0.5);
      const starts = shown.map((id) => rtl ? limit - all[id][1] : all[id][0]);
      if (starts.some((start, i) => i && start <= starts[i - 1])) samples.faults.push("order: " + shown);
      const edges = shown.map((id) => all[id]).sort((a, b) => a[0] - b[0]);
      if (edges.length && (edges[0][0] > gap + 17 || limit - edges.at(-1)[1] > gap + 17)) samples.faults.push("edge: " + JSON.stringify([edges[0][0], limit - edges.at(-1)[1]]));
      edges.forEach((edge, i) => { if (i && edge[0] - edges[i - 1][1] > gap + 3) samples.faults.push("hole: " + (edge[0] - edges[i - 1][1]) + " before " + edge[0]); });
      const now = Number(carousel.getValue());
      if (samples.seen.at(-1) !== now) samples.seen.push(now);
      requestAnimationFrame(tick);
    };
    tick();
  },
  // The position of a slide's start in each frame, against the frame's time.
  trace(index) {
    samples = [];
    const tick = (time) => { if (!samples) return; const band = bands()[index]; samples.push([time, band ? band[1] : null]); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  },
  // What the live region says from here on.
  hear() {
    const live = carousel.element.querySelector("[aria-live]");
    window.heard = [];
    new MutationObserver(() => { if (live.textContent) window.heard.push(live.textContent); }).observe(live, { childList: true, characterData: true, subtree: true });
  },
  heard() { return window.heard; },
  live() { return carousel.element.querySelector("[aria-live]")?.textContent ?? null; },
  busy() { return strip.querySelector("[aria-busy=true]") !== null; },
  added() { return [...carousel.element.children].map((el) => el.className === "mtrl-carousel__scroller" ? ".mtrl-carousel__scroller" : el.hasAttribute("aria-live") ? "[aria-live]" : el.outerHTML.slice(0, 80)); },
  labels() { return carousel.slides.getElements().map((el) => [el.getAttribute("aria-label"), el.getAttribute("aria-hidden"), el.hasAttribute("inert")]); },
  watch(index) { samples = []; const tick = () => { if (!samples) return; const band = bands()[index]; if (band) samples.push(band[1]); requestAnimationFrame(tick); }; tick(); },
  // Every painted frame: how far the first slide's start and the last slide's end are from their edge.
  // The same in the bounds: the strip moved by the wheel from each end inwards, 1 px at a time.
  async inside(count) {
    const limit = strip.getBoundingClientRect().width, rtl = host.dir === "rtl", out = { first: 0, last: Infinity };
    for (const [end, way] of [[0, 1], [count - 1, -1]]) {
      carousel.goTo(end);
      await this.rest();
      for (let i = 0; i < 700; i++) {
        const now = bands();
        if (now[0]) out.first = Math.max(out.first, rtl ? limit - now[0][1] : now[0][0]);
        if (now[count - 1]) out.last = Math.min(out.last, rtl ? -now[count - 1][0] : now[count - 1][1] - limit);
        strip.dispatchEvent(new WheelEvent("wheel", { deltaX: way * (rtl ? -1 : 1), bubbles: true, cancelable: true }));
      }
      await new Promise((done) => setTimeout(done, 200));
      await this.rest();
    }
    return out;
  },
  ends(count) {
    const limit = strip.getBoundingClientRect().width, rtl = host.dir === "rtl";
    samples = { first: 0, last: Infinity, frames: 0 };
    const tick = () => {
      if (!samples) return;
      const now = bands();
      const from = (band) => rtl ? limit - band[1] : band[0], to = (band) => rtl ? band[0] : limit - band[1];
      if (now[0]) samples.first = Math.max(samples.first, from(now[0]));
      if (now[count - 1]) samples.last = Math.min(samples.last, -to(now[count - 1]));
      samples.frames++;
      requestAnimationFrame(tick);
    };
    tick();
  },
  hide(time) {
    Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
    Object.defineProperty(document, "hidden", { value: true, configurable: true });
    const event = new Event("visibilitychange");
    if (time) Object.defineProperty(event, "timeStamp", { value: time });
    document.dispatchEvent(event);
    delete document.visibilityState; delete document.hidden;
  },
  swallowUp() { unseen.add("pointerup"); strip.releasePointerCapture(held); },
  lose() { strip.releasePointerCapture(held); },
  blur() { window.dispatchEvent(new Event("blur")); },
  // A trusted pointer's own, as Chrome on macOS sends it before the pointerup.
  buttonUp() { strip.dispatchEvent(new PointerEvent("pointermove", { pointerId: pressed, pointerType: "mouse", isPrimary: true, bubbles: true, buttons: 0, button: -1, clientX: lastX, clientY: lastY })); },
  // The trusted clicks: the slide each was on, and how many reached one.
  clicks() {
    const told = { on: [], reached: 0 };
    addEventListener("click", (event) => told.on.push(Number(event.target.closest(".mtrl-carousel__item")?.dataset.index ?? -1)), { capture: true, signal: (clicking = new AbortController()).signal });
    for (const item of carousel.slides.getElements()) item.addEventListener("click", () => { told.reached++; }, { signal: clicking.signal });
    clicked = told;
  },
  told() { clicking.abort(); return clicked; },
  cancel() { strip.dispatchEvent(new PointerEvent("pointercancel", { pointerId: held, bubbles: true, isPrimary: true })); },
  press(init) {
    const { x, y } = strip.getBoundingClientRect();
    const fire = (type, at, extra = {}) => strip.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 77, pointerType: "mouse", isPrimary: true, button: type === "pointermove" ? -1 : 0, buttons: 1, clientX: x + at, clientY: y + 10, ...init, ...extra }));
    fire("pointerdown", 400);
    for (const at of [380, 340, 300]) fire("pointermove", at);
  },
  // A flick with its own clock: samples 8 ms apart, at a speed along the strip and an angle from it.
  async flick({ speed, angle, pointerType = "mouse" }) {
    const { x, y } = strip.getBoundingClientRect(), way = host.dir === "rtl" ? 1 : -1, step = speed * 0.008;
    const fire = (type, i, buttons) => strip.dispatchEvent(Object.defineProperty(new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 91, pointerType, isPrimary: true, button: type === "pointermove" ? -1 : 0, buttons,
      clientX: x + 400 + way * i * step, clientY: y + 20 + i * step * Math.tan(angle * Math.PI / 180) }), "timeStamp", { value: 1000 + i * 8 }));
    const until = (time) => { while (performance.now() < time); };
    const start = performance.now();
    fire("pointerdown", 0, 1);
    for (let i = 1; i <= 6; i++) { until(start + i * 8); fire("pointermove", i, 1); }
    fire("pointerup", 6, 0);
    const released = carousel.getValue();
    await this.rest();
    return [released, carousel.getValue()];
  },
  // A wheel's events on a clock of their own: [time, delta along the axis]; told where each puts the strip.
  turns(events, { vertical = false, shift = false } = {}) {
    return events.map(([time, delta]) => {
      const event = new WheelEvent("wheel", { bubbles: true, cancelable: true, composed: true, deltaX: vertical ? 0 : delta, deltaY: vertical ? delta : 0, shiftKey: shift });
      Object.defineProperty(event, "timeStamp", { value: time });
      strip.dispatchEvent(event);
      return place();
    });
  },
  // A mouse's drag and its end on a clock of their own: [type, time, x, buttons], after a press held still.
  async sequence(events) {
    const slide = carousel.slides.getElements()[1], { y } = strip.getBoundingClientRect();
    const fire = ([type, time, x, buttons]) => {
      if (type === "visibilitychange") return this.hide(time);
      const event = type === "blur" ? new Event(type)
        : new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 91, pointerType: "mouse", isPrimary: true, button: type === "pointermove" ? -1 : 0, buttons, clientX: x, clientY: y + 20 });
      Object.defineProperty(event, "timeStamp", { value: time });
      (type === "blur" ? window : type === "pointerdown" ? slide : strip).dispatchEvent(event);
    };
    const [, time, x] = events[0];
    if (events[0][0] !== "pointerdown") fire(["pointerdown", time - 500, x, 1]);
    const before = changes.length;
    events.forEach(fire);
    const out = { released: carousel.getValue(), place: place(), dragging: carousel.element.dataset.dragging ?? null };
    // The click that follows a release inside.
    const target = carousel.slides.getElements().at(-2);
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, composed: true, detail: 1 }));
    out.clicked = carousel.getValue();
    await this.rest();
    return { ...out, rested: carousel.getValue(), last: changes.slice(before).at(-1) ?? null };
  },
  dragstart(selector) {
    const event = new DragEvent("dragstart", { bubbles: true, cancelable: true });
    strip.querySelector(selector).dispatchEvent(event);
    return event.defaultPrevented;
  },
  samples() { const out = samples; samples = null; return out; },
  call(name, ...args) { carousel[name](...args); },
  api(name, ...args) { carousel.slides[name](...args); },
  content(i) { return carousel.slides.getSlide(i).content; },
  focus(i) { carousel.slides.getElements().find((el) => el.dataset.index === String(i)).focus({ preventScroll: true }); },
  field(i) { carousel.slides.getElements().find((el) => el.dataset.index === String(i)).querySelector("input").focus({ preventScroll: true }); },
  size(width, height) { host.style.width = width + "px"; if (height) host.style.height = height + "px"; },
  show(on) { host.style.display = on ? "" : "none"; },
  flip(dir) { host.dir = dir; },
  node(i) { return (window.nodes ??= {})[i] ??= carousel.slides.getSlide(i).content; },
  sameNode(i) { const node = window.nodes[i]; return node.isConnected && node.parentElement.dataset.index === String(i) && node.querySelector("input").value; },
  type(i, value) { this.node(i).querySelector("input").value = value; },
  redirect(i) { carousel.slides.getElements().find((el) => el.dataset.index === String(i)).addEventListener("focusin", () => carousel.goTo(12), { once: true }); },
};
window.ready = true;
</script>`;
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
  const { pathname } = new URL(request.url);
  if (pathname === "/carousel.js") return new Response(script, { headers: { "Content-Type": "text/javascript" } });
  if (pathname === "/picture.svg") return new Response('<svg xmlns="http://www.w3.org/2000/svg" width="120" height="90"><rect width="120" height="90" fill="teal"/></svg>', { headers: { "Content-Type": "image/svg+xml" } });
  if (pathname === "/styles.css") return new Response(css, { headers: { "Content-Type": "text/css" } });
  return new Response(html, { headers: { "Content-Type": "text/html" } });
} });

interface State {
  value: number; changes: number[]; bands: Record<string, [number, number]>; focused: number | null; outside?: string; mounted: number[];
  hash: string; pageY: number; dragging: string | null; place: string; inner: number[]; held: boolean; selection: string; box: { x: number; y: number; width: number; height: number };
}
let failures = 0;
const only = process.env.ONLY;
const sets: Record<string, RegExp> = { keys: /arrows|Tab goes|focused slide|key's focus|a field in a slide|Home and End|\brtl\b|direction flip/ };
const rows = process.env.ROWS ? sets[process.env.ROWS] : undefined;
if (process.env.ROWS && !rows) throw new Error(`no rows ${process.env.ROWS}; there are ${Object.keys(sets).join(", ")}`);
const [shard, shards] = (process.env.SHARD ?? "1/1").split("/").map(Number) as [number, number];
if (!(shards >= 1 && shard >= 1 && shard <= shards)) throw new Error(`SHARD is k/n, not ${process.env.SHARD}`);

const run = async (name: string, page: Page) => {
  const on = (page: Page) => <T = void>(method: string, ...args: unknown[]): Promise<T> =>
    page.evaluate(([method, args]) => (window as never as { fixture: Record<string, (...args: unknown[]) => unknown> }).fixture[method as string]!(...(args as unknown[])), [method, args] as const) as Promise<T>;
  const fixture = on(page);
  const mount = (options = {}) => fixture("mount", options);
  const state = () => fixture<State>("state");
  const rest = () => fixture("rest");
  const strokes = async (from: [number, number], to: [number, number], steps: number, gap: number, hold = 0) => {
    await page.mouse.move(...from);
    await page.mouse.down();
    for (let i = 1; i <= steps; i++) {
      await page.mouse.move(from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps);
      if (gap) await page.waitForTimeout(gap);
    }
    if (hold) await page.waitForTimeout(hold);
    await page.mouse.up();
  };
  /** The hand that the browser delivered, by the rule: the samples of the last 100 ms before the lift, px/s. */
  const deliveredHand = async (axis: "x" | "y"): Promise<number> => {
    const stamps = await fixture<Array<[type: string, time: number, x: number, y: number, buttons: number]>>("stamps");
    const up = stamps.find(([type]) => type === "pointerup")!;
    const trail = stamps.filter(([type, , , , buttons]) => type !== "pointerup" && buttons & 1).map(([, time, x, y]) => [time, axis === "x" ? x : y] as const);
    const latest = trail[trail.length - 1]!;
    if (up[1] - latest[0] > 100) return 0;
    let from = trail.find(([time]) => up[1] - time <= 100)!;
    if (latest[0] - from[0] < 20) from = trail[Math.max(0, trail.length - 8)]!;
    return latest[0] > from[0] ? ((from[1] - latest[1]) / (latest[0] - from[0])) * 1000 : 0;
  };
  const middle = async (): Promise<[number, number]> => {
    const { box } = await state();
    return [box.x + box.width / 2, box.y + box.height / 10];
  };
  let passed = 0;
  let ordinal = 0;
  const check = async (label: string, body: () => Promise<void>) => {
    if (only && !label.includes(only)) return;
    if (rows && !rows.test(label)) return;
    if (ordinal++ % shards !== shard - 1) return;
    try {
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await body();
      passed++;
    } catch (error) {
      failures++;
      // A case that stopped half way leaves nothing pressed for the next.
      await page.keyboard.up("Control");
      for (const button of ["left", "right"] as const) await page.mouse.up({ button });
      console.log(`FAIL ${name} ${label}: ${(error as Error).message.split("\n").slice(0, 12).join(" ")}`);
    }
  };

  for (const rtl of [false, true]) {
    const way = rtl ? 1 : -1;
    const side = rtl ? "rtl" : "ltr";
    for (const count of [3, 5, 8, 40]) await check(`throws ${side} stop at the end with ${count} slides and never pass it`, async () => {
      await mount({ count, rtl });
      const last = count - 1;
      await fixture("watch", last);
      // As many as it takes to be at the end, which is the machine's, and four more against it.
      for (let i = 0, against = 0; i < 40 && against < 4; i++) {
        if ((await state()).value === last) against++;
        const [x, y] = await middle();
        await strokes([x - way * 180, y], [x + way * 180, y], 4, 4);
        if (i % 2) await rest();
      }
      await rest();
      const samples = await fixture<number[]>("samples");
      const end = await state();
      const { bands, box } = end;
      const [from, to] = bands[last]!;
      assert.ok(rtl ? Math.abs(from - 16) <= 1 || count <= 3 : Math.abs(to - (box.width - 16)) <= 1, `last slide at ${from}..${to} of ${box.width}`);
      if (!rtl) assert.ok(Math.min(...samples) >= box.width - 17, `the last slide's end went to ${Math.min(...samples)}`);
      assert.equal(end.value, last);
      // Where goTo(last) rests is where the hand stops.
      await fixture("call", "goTo", last);
      await rest();
      const { bands: again } = await state();
      for (const key of Object.keys(bands)) assert.ok(again[key] && Math.abs(again[key]![0] - bands[key]![0]) < 0.6, `slide ${key} ${bands[key]} then ${again[key]}`);
      assert.deepEqual(end.inner.map(Math.abs), [0, 0, 0]);
    });
    await check(`a throw ${side} goes on in its direction and reports its landing`, async () => {
      await mount({ rtl });
      const [x, y] = await middle();
      await strokes([x, y], [x + way * 120, y], 5, 8);
      const released = await state();
      assert.ok(released.value >= 1, `released at ${released.value}`);
      assert.equal(released.dragging, null);
      await rest();
      const { value, changes } = await state();
      assert.equal(value, released.value, "the landing is reported at the release");
      assert.equal(new Set(changes).size, changes.length, `${changes}`);
    });
    await check(`a slow drag ${side} past half a slide lands on the next, and short of it returns`, async () => {
      await mount({ rtl });
      const [x, y] = await middle();
      await strokes([x, y], [x + way * 90, y], 10, 10, 150);
      await rest();
      assert.equal((await state()).value, 0);
      await strokes([x, y], [x + way * 190, y], 10, 10, 150);
      await rest();
      const { value, changes } = await state();
      assert.equal(value, 1);
      assert.deepEqual(changes, [1]);
    });
    await check(`arrows ${side} move the focus and the strip, with one change each`, async () => {
      await mount({ rtl, count: 200 });
      await fixture("focus", 0);
      const forward = rtl ? "ArrowLeft" : "ArrowRight", backward = rtl ? "ArrowRight" : "ArrowLeft";
      for (let i = 1; i <= 12; i++) {
        await page.keyboard.press(forward);
        const now = await state();
        assert.equal(now.focused, i);
        assert.equal(now.value, i);
      }
      await page.keyboard.press(backward);
      assert.equal((await state()).focused, 11);
      await page.keyboard.press("End");
      const end = await state();
      assert.equal(end.focused, 199);
      await rest();
      await page.keyboard.press("Home");
      assert.equal((await state()).focused, 0);
      await rest();
      const done = await state();
      assert.deepEqual(done.changes, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 11, 199, 0]);
      assert.ok(done.mounted.length <= 18, `${done.mounted.length} mounted`);
      assert.equal(done.outside, "");
    });
  }

  await check("a press and a click select, a press alone does not move", async () => {
    await mount();
    const before = await state();
    const { box, bands } = before;
    await page.mouse.move(box.x + bands["1"]![0] + 60, box.y + 120);
    await page.mouse.down();
    await page.waitForTimeout(120);
    assert.equal((await state()).place, before.place);
    await page.mouse.up();
    await rest();
    const after = await state();
    assert.deepEqual(after.changes, [1]);
    assert.equal(after.focused, 1);
  });
  await check("a link in a slide is followed by a click, and not by a drag over it", async () => {
    await mount();
    const link = page.locator('.mtrl-carousel__item[data-index="0"] a');
    const box = (await link.boundingBox())!;
    await strokes([box.x + 8, box.y + 8], [box.x - 110, box.y + 8], 8, 10, 150);
    assert.equal((await state()).hash, "");
    await rest();
    await fixture("call", "goTo", 0);
    await rest();
    await link.click();
    assert.equal((await state()).hash, "#slide-0");
  });
  await check("a field in a slide keeps its keys and its pointer", async () => {
    await mount();
    await fixture("field", 1);
    await rest();
    await fixture("reset");
    for (let i = 0; i < 4; i++) await page.keyboard.press("ArrowRight");
    await page.keyboard.type("d");
    assert.equal(await page.locator('.mtrl-carousel__item[data-index="1"] input').inputValue(), "abcd");
    const before = await state();
    const box = (await page.locator('.mtrl-carousel__item[data-index="1"] input').boundingBox())!;
    await strokes([box.x + 20, box.y + 8], [box.x + 70, box.y + 8], 6, 10);
    await rest();
    const after = await state();
    assert.deepEqual(after.changes, []);
    assert.equal(after.place, before.place);
  });
  await check("Tab goes from slide to slide past the first window, and the focused slide is selected", async () => {
    await mount({ count: 60 });
    await page.locator("#before").focus();
    const seen: Array<number | null> = [];
    const tab = name === "webkit" ? "Alt+Tab" : "Tab";
    for (let i = 0; i < 75; i++) {
      await page.keyboard.press(tab);
      const { focused, value } = await state();
      if (focused === null) break;
      seen.push(focused);
      assert.equal(value, focused);
    }
    assert.equal(seen[0], 0);
    assert.ok(seen[seen.length - 1]! >= 24, `reached ${seen[seen.length - 1]}`);
    assert.ok(seen.every((value, i) => i === 0 || value === seen[i - 1] || value === seen[i - 1]! + 1), `${seen}`);
  });
  await check("a focused slide keeps its focus while the strip goes away, and leaves the page with it", async () => {
    await mount();
    await fixture("focus", 0);
    await fixture("call", "goTo", 30);
    await rest();
    const away = await state();
    assert.equal(away.focused, 0);
    assert.ok(away.mounted.includes(0) && away.mounted[0] === 0, `${away.mounted}`);
    await page.locator("#after").focus();
    assert.ok(!(await state()).mounted.includes(0));
  });
  await check("an app that goes elsewhere on a key's focus wins", async () => {
    await mount();
    await fixture("focus", 0);
    await fixture("redirect", 1);
    await page.keyboard.press("ArrowRight");
    assert.deepEqual((await state()).changes, [12]);
  });
  await check("next, prev and goTo report their target once, from where the strip is going", async () => {
    await mount();
    await fixture("call", "next");
    await fixture("call", "next");
    await fixture("call", "next");
    await rest();
    await fixture("call", "prev");
    await fixture("call", "goTo", 35);
    await rest();
    await fixture("call", "goTo", 99);
    await fixture("call", "goTo", -4);
    await rest();
    const { changes, mounted } = await state();
    assert.deepEqual(changes, [1, 2, 3, 2, 35, 39, 0]);
    assert.deepEqual(mounted, [...mounted].sort((a, b) => a - b));
  });
  await check("a vertical wheel moves the page", async () => {
    await mount();
    await page.mouse.move(...await middle());
    await page.mouse.wheel(0, 120);
    await page.waitForFunction(() => scrollY > 50);
    assert.equal((await state()).value, 0);
  });
  await check("a horizontal wheel moves the strip", async () => {
    await mount();
    await page.mouse.move(...await middle());
    for (let i = 0; i < 3; i++) { await page.mouse.wheel(120, 0); await page.waitForTimeout(120); await rest(); }
    await page.mouse.wheel(-120, 0); await page.waitForTimeout(120);
    await rest();
    const { value, changes } = await state();
    assert.equal(value, 2);
    assert.deepEqual(changes, [1, 2, 3, 2]);
  });
  await check("a trackpad spring lands on a slide ahead", async () => {
    await mount();
    await page.mouse.move(...await middle());
    for (let i = 0; i < 12; i++) await page.mouse.wheel(18, 0);
    await page.waitForTimeout(250);
    await rest();
    const { value, bands } = await state();
    assert.ok(value >= 1 && value <= 4, String(value));
    assert.ok(Math.abs(bands[value]![0]) < 1 || Math.abs(bands[value]![0] - 16) < 1, `${bands[value]}`);
  });
  await check("a trackpad that takes over a movement reports the slides it reaches", async () => {
    await mount();
    await page.mouse.move(...await middle());
    await fixture("call", "goTo", 30);
    await page.mouse.wheel(18, 0);
    await page.waitForTimeout(250);
    await rest();
    const { value, bands } = await state();
    assert.ok(value < 30, `${value}`);
    assert.ok(bands[value]![0] > -1 && bands[value]![0] < 17, `${bands[value]}`);
  });
  await check("goTo takes the strip from a drag", async () => {
    await mount();
    const [x, y] = await middle();
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 30, y);
    await page.mouse.move(x - 60, y);
    await fixture("call", "goTo", 5);
    await page.mouse.move(x - 120, y);
    assert.equal((await state()).dragging, null);
    await page.mouse.up();
    await rest();
    assert.equal((await state()).value, 5);
  });
  await check("the wheel option turns a vertical wheel into slides, and the page scrolls at the end", async () => {
    await mount({ wheel: true, count: 6 });
    await page.mouse.move(...await middle());
    await page.mouse.wheel(0, 120);
    await rest();
    const first = await state();
    assert.deepEqual(first.changes, [1]);
    assert.equal(first.pageY, 0);
    await page.mouse.wheel(0, 4000);
    await rest();
    assert.equal((await state()).value, 5);
    await page.mouse.wheel(0, 120);
    await page.waitForFunction(() => scrollY > 50);
  });
  await check("setWheel turns the option off in place", async () => {
    await mount({ wheel: true });
    await fixture("call", "setWheel", false);
    await page.mouse.move(...await middle());
    await page.mouse.wheel(0, 120);
    await page.waitForFunction(() => scrollY > 50);
    assert.equal((await state()).value, 0);
  });
  // A trackpad's swipe: a ramp and a momentum tail, 16 ms apart.
  const swiped = (way: number, size: (delta: number) => number[]): Array<[number, number]> => {
    const deltas = [2, 10, 18, 25, 33, 41, 49, 57, 64, 72, 80, 74, 69, 64, 59, 54, 49, 45, 41, 37, 33, 29, 26, 23, 20, 17, 15, 12, 10, 8, 7, 5, 4, 3, 2, 1, 1];
    return deltas.flatMap(size).map((delta, i): [number, number] => [1000 + i * 16, way * delta]);
  };
  for (const [variant, loop, rtl] of [["multi-browse", false, false], ["multi-browse", true, true], ["hero", false, false], ["hero-center", true, false], ["full-screen", false, false], ["uncontained", false, false]] as const) await check(`touchpad: a swipe in ${variant}${loop ? " in a loop" : ""}${rtl ? " rtl" : ""} is followed whatever the size of its deltas`, async () => {
    const vertical = variant === "full-screen", way = rtl ? -1 : 1;
    const options = { variant, loop, rtl, count: 60, width: 760, height: 340, initialSlide: 5, ...(variant.startsWith("hero") ? { itemWidth: 420 } : {}) };
    const small = (delta: number) => [...Array(Math.floor(delta / 5)).fill(5), ...(delta % 5 ? [delta % 5] : [])];
    const swipe = async (size: (delta: number) => number[]) => {
      await mount(options);
      const start = (await state()).place;
      const got = await fixture<string[]>("turns", swiped(way, size), { vertical });
      if (variant === "uncontained") {
        assert.equal(new Set(got).size, got.length, "each free delta moves the strip");
      } else {
        assert.ok(got.every(place => place === start), "a turn schedules a spring without jumping");
      }
      await rest();
      const end = await state();
      assert.notEqual(end.place, start);
      assert.ok(end.value > 5);
      return end.value;
    };
    const slow = await swipe(small);
    const fast = await swipe(delta => [delta]);
    if (variant === "uncontained") assert.equal(fast, slow);
    else assert.ok(fast >= slow, "a faster swipe reaches at least as far");
  });
  for (const [variant, loop, rtl] of [["multi-browse", false, false], ["multi-browse", true, false], ["multi-browse", true, true], ["hero", false, false], ["hero-center", true, false], ["full-screen", false, false], ["uncontained", true, false]] as const) {
    const vertical = variant === "full-screen", way = rtl ? -1 : 1;
    const options = { variant, loop, rtl, snap: false, count: 60, width: 760, height: 340, initialSlide: 5, ...(variant.startsWith("hero") ? { itemWidth: 420 } : {}) };
    const label = `${variant}${loop ? " in a loop" : ""}${rtl ? " rtl" : ""}`;
    await check(`snap off: a swipe in ${label} is followed and rests where it ends`, async () => {
      await mount(options);
      const small = await fixture<string[]>("turns", swiped(way, (delta) => [...Array(Math.floor(delta / 5)).fill(5), ...(delta % 5 ? [delta % 5] : [])]), { vertical });
      await mount(options);
      // A hard start too: the first delta is 45.
      for (const [events, places] of [[swiped(way, (delta) => [delta]), small], [[[5000, way * 45], [5033, way * 94], [5066, way * 20]] as Array<[number, number]>, null]] as const) {
        const from = (await state()).place;
        const got = await fixture<string[]>("turns", events, { vertical });
        assert.notEqual(got[0], from, "from the first event");
        if (places) assert.equal(got.at(-1), places.at(-1), "the same distance, the same place");
        assert.equal(new Set(got).size, got.length, "each event moves it");
        await page.waitForTimeout(900);
        const { place, value, changes } = await state();
        assert.equal(place, got.at(-1), "nothing moves after it");
        assert.equal(changes.at(-1) ?? 5, value);
      }
    });
    await check(`snap off: a hand in ${label} is thrown freely, and a slow one rests where it lets go`, async () => {
      await mount(options);
      const [x, top] = await middle();
      // The whole stroke is in the window.
      const y = vertical ? top + 160 : top;
      await strokes([x, y], vertical ? [x, y - 90] : [x - way * 90, y], 10, 10, 150);
      const released = await state();
      await rest();
      assert.equal((await state()).place, released.place, "a slow release moves nothing");
      await fixture("turns", [[9000, way * 37]], { vertical });
      const before = (await state()).place;
      await strokes([x, y], vertical ? [x, y - 120] : [x - way * 120, y], 4, 4);
      const hand = Math.abs(await deliveredHand(vertical ? "y" : "x"));
      const let_go = (await state()).place;
      await rest();
      const { place: rested, value } = await state();
      assert.notEqual(let_go, before);
      if (hand < 400) console.log(`${name}: snap off, ${label}: the hand delivered is ${hand.toFixed(0)} px/s, no throw`);
      assert.equal(rested !== let_go, hand >= 400, `thrown on at ${hand.toFixed(0)} px/s`);
      // On no stop: there and back by the API.
      await fixture("call", "goTo", value + 1);
      await rest();
      await fixture("call", "goTo", value);
      await rest();
      assert.notEqual((await state()).place, rested, "it did not land on a stop");
    });
  }
  await check("snap off: the API and the arrows still go to a slide, and a strip with ends stops at them", async () => {
    await mount({ snap: false, count: 12, initialSlide: 4 });
    await fixture("call", "goTo", 6);
    await rest();
    const stop = (await state()).place;
    await fixture("turns", [[1000, 60]]);
    assert.notEqual((await state()).place, stop);
    await fixture("call", "goTo", 6);
    await rest();
    assert.equal((await state()).place, stop);
    await fixture("focus", 6);
    await page.keyboard.press("ArrowRight");
    await rest();
    assert.equal((await state()).value, 7);
    await fixture("turns", swiped(1, (delta) => [delta, delta]));
    const end = (await state()).place;
    await fixture("call", "goTo", 11);
    await rest();
    assert.equal((await state()).place, end);
  });
  // Hard starts reach further when the events are closer together.
  const hard: Record<string, number[]> = {
    "80, 160, 79, 53": [80, 160, 79, 53, 41, 30, 22, 15, 9, 5, 2, 1], "45, then 94": [45, 94, 150, 120, 20, 1],
    "60 eight times": [60, 60, 60, 60, 60, 60, 60, 60, 44, 30, 18, 9, 4, 1], "37, then 1 px": [37, 1, 1],
  };
  for (const [label, deltas] of Object.entries(hard)) await check(`touchpad: a hard start, ${label}, is followed from its first event`, async () => {
    let previous = Infinity;
    for (const gap of [8, 16, 33]) {
      await mount({ count: 60, initialSlide: 5 });
      const start = (await state()).place;
      const places = await fixture<string[]>("turns", deltas.map((delta, i): [number, number] => [1000 + i * gap, delta]));
      assert.ok(places.every(place => place === start), "no jump on a hard start");
      await rest();
      const { value, place } = await state();
      assert.ok(value > 5 && value <= previous, `${gap} ms reaches slide ${value}, previous ${previous}`);
      previous = value;
      assert.notEqual(place, start);
    }
  });
  await check("touchpad: a notched wheel's clicks, also with Shift, spring to the next slide", async () => {
    for (const [notch, shift] of [[100, false], [120, false], [53, false], [100, true]] as const) {
      await mount({ count: 60, initialSlide: 5 });
      const start = (await state()).place;
      const places = await fixture<string[]>("turns", [[1000, notch]], { shift });
      assert.equal(places[0], start, "no pixel jump before the spring");
      await page.waitForTimeout(120);
      await rest();
      const { value, place } = await state();
      assert.equal(value, 6, `${notch} px${shift ? " with Shift" : ""}`);
      await fixture("call", "goTo", 7);
      await rest();
      await fixture("call", "goTo", 6);
      await rest();
      assert.equal(place, (await state()).place, "on its stop");
    }
    for (const [variant, loop, rtl] of [["multi-browse", true, false], ["multi-browse", false, true], ["hero", false, false], ["hero-center", true, false], ["full-screen", false, false]] as const) {
      await mount({ variant, loop, rtl, count: 60, width: 760, height: 340, initialSlide: 5, ...(variant.startsWith("hero") ? { itemWidth: 420 } : {}) });
      for (const [size, to] of [[100, 6], [100, 7], [-100, 6]] as const) {
        await fixture("turns", [[size * 10 + to * 1e5, (rtl ? -1 : 1) * size]], { vertical: variant === "full-screen" });
        await page.waitForTimeout(120);
        await rest();
        assert.equal((await state()).value, to, `${variant}${loop ? " in a loop" : ""}${rtl ? " rtl" : ""}`);
      }
    }
    // Three fast ones are further on than one.
    await mount({ count: 60, initialSlide: 5 });
    await fixture("turns", [[1000, 100], [1016, 100], [1032, 100]]);
    await page.waitForTimeout(120);
    await rest();
    const { value } = await state();
    assert.ok(value > 6, `${value}`);
    // With snap off a notch is its delta alone.
    await mount({ count: 60, initialSlide: 5, snap: false });
    const [free] = await fixture<string[]>("turns", [[1000, 100]]);
    await page.waitForTimeout(400);
    assert.equal((await state()).place, free);
  });
  await check("an uncontained strip coasts and stays where it stops", async () => {
    await mount({ variant: "uncontained" });
    const [x, y] = await middle();
    const before = (await state()).bands["0"]![0];
    await strokes([x, y], [x - 130, y], 10, 10, 150);
    await rest();
    const slow = (await state()).bands["0"]![0];
    assert.ok(Math.abs(before - slow - 130) < 2, `${before} to ${slow}`);
    await strokes([x, y], [x - 200, y], 4, 4);
    await rest();
    const { value } = await state();
    assert.ok(value >= 1, `${value}`);
  });
  for (const variant of ["multi-browse", "hero", "hero-center", "full-screen", "uncontained"]) await check(`guideline: ${variant} ${variant === "uncontained" ? "stops where it is let go" : "snaps when released, slow or thrown"}`, async () => {
    const vertical = variant === "full-screen";
    await mount({ variant, width: 560, height: 340, count: 60, initialSlide: 4, ...(variant.startsWith("hero") ? { itemWidth: 420 } : {}) });
    for (const [travel, steps, gap, hold] of [[90, 10, 10, 150], [160, 4, 4, 0]] as const) {
      const [x, y] = await middle();
      await strokes([x, y], vertical ? [x, y - travel] : [x - travel, y], steps, gap, hold);
      await rest();
      const { value, place } = await state();
      // Where a slide's own stop is: there and back by the API.
      await fixture("call", "goTo", value + 1);
      await rest();
      await fixture("call", "goTo", value);
      await rest();
      const { value: back, place: stop } = await state();
      assert.equal(back, value);
      assert.equal(stop === place, variant !== "uncontained", `${travel} px: ${place} and the stop of ${value} ${stop}`);
    }
  });
  for (const variant of ["hero", "hero-center"]) await check(`a throw in ${variant} goes one slide`, async () => {
    await mount({ variant, itemWidth: 420, width: 560, initialSlide: 2 });
    const [x, y] = await middle();
    await strokes([x, y], [x - 160, y], 4, 4);
    await rest();
    assert.equal((await state()).value, 3);
  });
  await check("full-screen moves with a vertical drag, a wheel and the vertical arrows", async () => {
    await mount({ variant: "full-screen", height: 300 });
    const [x, y] = await middle();
    await strokes([x, y + 150], [x, y - 30], 10, 12, 150);
    await rest();
    assert.equal((await state()).value, 1);
    await page.mouse.wheel(0, 120);
    await rest();
    assert.equal((await state()).value, 2);
    await fixture("focus", 2);
    await page.keyboard.press("ArrowDown");
    const { focused, value, pageY } = await state();
    assert.deepEqual([focused, value, pageY], [3, 3, 0]);
  });
  await check("reduced motion goes there at once", async () => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mount();
    await fixture("call", "goTo", 20);
    const at = await state();
    assert.ok(at.mounted.includes(20));
    const [x, y] = await middle();
    await strokes([x, y], [x - 160, y], 4, 4);
    const released = await state();
    await rest();
    assert.equal((await state()).place, released.place);
    assert.ok(released.value > 20);
  });
  await check("a resize keeps the slide and the share of the way to the next", async () => {
    await mount({ variant: "uncontained" });
    const [x, y] = await middle();
    await strokes([x, y], [x - 130, y], 10, 10, 150);
    await rest();
    const before = await state();
    await fixture("size", 520);
    await rest();
    const after = await state();
    assert.ok(Math.abs(after.bands["0"]![0] - before.bands["0"]![0]) < 1);
    await mount();
    await fixture("call", "goTo", 17);
    await rest();
    await fixture("reset");
    for (const width of [400, 1000, 333.3]) {
      await fixture("size", width);
      await rest();
      const now = await state();
      assert.equal(now.value, 17);
      assert.ok(now.bands["17"]![0] > -1 && now.bands["17"]![0] < 20, `${width}: ${now.bands["17"]}`);
      assert.deepEqual(now.changes, []);
    }
    await fixture("show", false);
    await page.waitForTimeout(60);
    await fixture("show", true);
    await rest();
    assert.equal((await state()).value, 17);
  });
  await check("a direction flip at rest mirrors the strip", async () => {
    await mount();
    await fixture("call", "goTo", 3);
    await rest();
    const before = await state();
    await fixture("flip", "rtl");
    await rest();
    const after = await state();
    assert.equal(after.value, 3);
    assert.ok(Math.abs(after.box.width - before.bands["3"]![0] - after.bands["3"]![1]) < 1, `${before.bands["3"]} ${after.bands["3"]}`);
  });
  await check("slides added or removed keep the one that is shown", async () => {
    await mount();
    await fixture("call", "goTo", 10);
    await rest();
    const before = await state();
    await fixture("reset");
    await fixture("api", "addSlides", [{ title: "new" }, { title: "new too" }], 0);
    await rest();
    const added = await state();
    assert.equal(added.value, 12);
    assert.deepEqual(added.changes, [12]);
    assert.ok(Math.abs(added.bands["12"]![0] - before.bands["10"]![0]) < 1);
    await fixture("api", "removeSlide", 0);
    await fixture("api", "removeSlide", 30);
    await rest();
    const removed = await state();
    assert.equal(removed.value, 11);
    await fixture("api", "removeSlide", 11);
    assert.equal((await state()).value, 11);
    for (let i = 0; i < 60; i++) await fixture("api", "removeSlide", 0);
    assert.deepEqual((await state()).mounted, []);
    await fixture("api", "addSlide", { title: "one" });
    await rest();
    assert.deepEqual((await state()).mounted, [0]);
  });
  await check("an element given as content comes back as it was left", async () => {
    await mount();
    await fixture("node", 0);
    await fixture("type", 0, "typed");
    await fixture("call", "goTo", 12);
    await rest();
    assert.ok(!(await state()).mounted.includes(0));
    await fixture("call", "goTo", 0);
    await rest();
    assert.equal(await fixture("sameNode", 0), "typed");
    await fixture("api", "updateSlide", 1, { title: "Other", description: "About" });
    assert.equal(await page.locator('.mtrl-carousel__item[data-index="1"]').getAttribute("aria-label"), "Other, 2 of 40");
  });
  await check("a drag under zoom follows the pointer", async () => {
    await mount({ zoom: 0.5, width: 1400, height: 400 });
    const { box, bands } = await state();
    await page.mouse.move(box.x + 300, box.y + 60);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(box.x + 300 - i * 5, box.y + 60);
    const now = (await state()).bands;
    await page.mouse.up();
    const moved = bands["4"]![0] - now["4"]![0];
    assert.ok(Math.abs(moved - 40) < 8, `40 px of pointer moved ${moved}`);
  });
  await check("a press that leaves the window or is taken ends", async () => {
    await mount();
    const [x, y] = await middle();
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 60, y);
    assert.equal((await state()).dragging, "true");
    // Held still: a hand that moves is thrown.
    await page.waitForTimeout(150);
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await rest();
    const { dragging, value } = await state();
    assert.deepEqual([dragging, value], [null, 0]);
    await page.mouse.up();
  });
  await check("10,000 slides keep a window of at most 18", async () => {
    await mount({ count: 10000 });
    await fixture("call", "goTo", 7000);
    await rest();
    const { value, mounted } = await state();
    assert.equal(value, 7000);
    assert.ok(mounted.length <= 18 && mounted.includes(7000), `${mounted.length}`);
  });
  // ── A strip without ends ──────────────────────────────────
  for (const count of [41, 100]) for (const rtl of [false, true]) {
    const way = rtl ? 1 : -1, side = rtl ? "rtl" : "ltr";
    await check(`loop: a throw crosses 0 both ways, ${count} slides ${side}`, async () => {
      await mount({ count, rtl, loop: true });
      await fixture("seams");
      const [x, y] = await middle();
      await strokes([x, y], [x - way * 160, y], 14, 9);
      await rest();
      const back = await state();
      assert.ok(back.value >= count - 8 && back.value < count, `back to ${back.value}`);
      await strokes([x, y], [x + way * 160, y], 14, 9);
      await rest();
      await strokes([x, y], [x + way * 160, y], 14, 9);
      await rest();
      const forth = await state();
      assert.ok(forth.value < 12, `forth to ${forth.value}`);
      const { faults, frames } = await fixture<{ faults: string[]; frames: number }>("samples");
      assert.ok(frames > 40);
      assert.deepEqual(faults.slice(0, 3), []);
      assert.ok(Math.abs((rtl ? forth.box.width - forth.bands[forth.value]![1] : forth.bands[forth.value]![0]) - 16) < 1, `${forth.bands[forth.value]}`);
    });
    await check(`loop: every slide of ${count} rests as an interior slide of a long strip with ends, ${side}`, async () => {
      await mount({ count: 200, rtl });
      await fixture("call", "goTo", 100);
      await page.waitForTimeout(1500);
      await rest();
      const ends = await state();
      const relative = (now: State, at: number, count: number) => Object.fromEntries(Object.entries(now.bands)
        .filter(([, [from, to]]) => Math.min(to, now.box.width) - Math.max(from, 0) > 0.5)
        .map(([id, band]) => [((Number(id) - at + count + 20) % count) - 20, band]));
      const wanted = relative(ends, 100, 200);
      await mount({ count, rtl, loop: true });
      for (const at of [0, 1, 20, count - 2, count - 1]) {
        await fixture("call", "goTo", at);
        await rest();
        const shown = relative(await state(), at, count);
        assert.deepEqual(Object.keys(shown).sort(), Object.keys(wanted).sort(), `slide ${at}`);
        for (const [id, band] of Object.entries(wanted)) for (const edge of [0, 1]) {
          assert.ok(Math.abs(shown[id]![edge]! - band[edge]!) <= 1, `slide ${at}, ${id}: ${shown[id]} with ends ${band}`);
        }
      }
    });
  }
  for (const variant of ["multi-browse", "uncontained", "hero", "hero-center"]) await check(`loop: next and prev go round ${variant} in both directions, with the index in 0..n-1`, async () => {
    await mount({ variant, count: 8, width: 560, loop: true, ...(variant.startsWith("hero") ? { itemWidth: 400 } : {}) });
    await fixture("seams");
    for (let i = 0; i < 10; i++) { await fixture("call", "next"); if (i % 3) await rest(); }
    await rest();
    assert.equal((await state()).value, 2);
    for (let i = 0; i < 13; i++) { await fixture("call", "prev"); if (i % 4 === 0) await rest(); }
    await rest();
    const { value, changes } = await state();
    assert.equal(value, 5);
    assert.deepEqual(changes, [1, 2, 3, 4, 5, 6, 7, 0, 1, 2, 1, 0, 7, 6, 5, 4, 3, 2, 1, 0, 7, 6, 5]);
    const { faults } = await fixture<{ faults: string[] }>("samples");
    assert.deepEqual(faults.slice(0, 3), []);
  });
  await check("loop: full-screen goes round", async () => {
    await mount({ variant: "full-screen", height: 300, count: 4, loop: true });
    await fixture("call", "prev");
    await rest();
    assert.equal((await state()).value, 3);
    await fixture("call", "next");
    await rest();
    assert.equal((await state()).value, 0);
  });
  for (const count of [1, 2, 3, 4]) await check(`loop: a lap of ${count} shorter than the viewport shows each slide once and has ends`, async () => {
    // Where its ends are without the option
    await mount({ count, width: 900, snap: false });
    const inside = await fixture<{ first: number; last: number }>("inside", count);
    await mount({ count, width: 900, loop: true });
    await fixture("ends", count);
    const [x, y] = await middle();
    for (const direction of [1, -1, -1, 1]) await strokes([x, y], [x + direction * 200, y], 4, 4);
    await rest();
    const { first, last } = await fixture<{ first: number; last: number }>("samples");
    const { mounted } = await state();
    assert.deepEqual(mounted, Array.from({ length: count }, (_, i) => i));
    // The reference moves by whole pixels.
    assert.ok(first <= inside.first + 1 && last >= inside.last - 1, JSON.stringify({ first, last, inside }));
    await fixture("call", "goTo", 0);
    await fixture("call", "prev");
    assert.equal((await state()).value, 0);
  });
  await check("loop: a trackpad crosses 0, an uncontained strip coasts across it", async () => {
    await mount({ count: 41, loop: true });
    // Playwright's wheel cadence differs across browsers. At 16 ms the
    // 500 px gesture projects another 312.44 px across the loop seam.
    const [left, right] = (await state()).bands[0]!;
    const pitch = right - left + 8;
    await fixture("turns", Array.from({ length: 25 }, (_, i) => [1000 + i * 16, -20]));
    await rest();
    assert.equal((await state()).value, 41 - Math.round(812.44 / pitch));
    await mount({ variant: "uncontained", count: 41, loop: true });
    await fixture("seams");
    const [x, y] = await middle();
    for (let i = 0; i < 2; i++) { await strokes([x, y], [x + 220, y], 10, 14); await rest(); }
    const coasted = await state();
    assert.ok(coasted.value > 20, `${coasted.value}`);
    const { faults } = await fixture<{ faults: string[] }>("samples");
    assert.deepEqual(faults.slice(0, 3), []);
  });
  await check("loop: goTo takes the nearer way round, with the slides of the way", async () => {
    await mount({ count: 41, loop: true });
    await fixture("seams");
    await fixture("call", "goTo", 38);
    await rest();
    const { value, changes } = await state();
    assert.deepEqual([value, changes], [38, [38]]);
    const { faults, frames } = await fixture<{ faults: string[]; frames: number }>("samples");
    assert.deepEqual(faults.slice(0, 3), []);
    // Three pitches on the spring, and not thirty-eight.
    assert.ok(frames < 120, `${frames} frames`);
  });
  for (const rtl of [false, true]) await check(`loop: the arrows go round with the focus, Home and End to the first and last, ${rtl ? "rtl" : "ltr"}`, async () => {
    await mount({ count: 12, rtl, loop: true });
    await fixture("focus", 0);
    const forward = rtl ? "ArrowLeft" : "ArrowRight", backward = rtl ? "ArrowRight" : "ArrowLeft";
    await page.keyboard.press(backward);
    assert.equal((await state()).focused, 11);
    for (const to of [0, 1]) { await page.keyboard.press(forward); assert.equal((await state()).focused, to); }
    await page.keyboard.press("End");
    assert.equal((await state()).focused, 11);
    await rest();
    await page.keyboard.press("Home");
    await rest();
    const { focused, value, changes } = await state();
    assert.deepEqual([focused, value], [0, 0]);
    assert.deepEqual(changes, [11, 0, 1, 11, 0]);
  });
  await check("loop: the focused slide keeps its focus for laps, and the order of the page stays the strip's", async () => {
    await mount({ count: 24, loop: true });
    await fixture("focus", 0);
    await fixture("seams");
    for (let i = 0; i < 60; i++) { await fixture("call", "next"); if (i % 5 === 0) await rest(); }
    await rest();
    const { focused, value } = await state();
    assert.deepEqual([focused, value], [0, 12]);
    const { faults } = await fixture<{ faults: string[] }>("samples");
    assert.deepEqual(faults.slice(0, 3), []);
    const labels = await fixture<Array<[string, string | null, boolean]>>("labels");
    assert.ok(labels.every(([, hidden, inert]) => hidden === null && !inert), "no slide is a copy");
  });

  // ── What a screen reader is told ──────────────────────────
  await check("a11y: a person's movement is announced once at rest, and nothing else is", async () => {
    await page.reload();
    await page.waitForFunction(() => (window as never as { ready?: boolean }).ready);
    await mount({ count: 20 });
    assert.equal(await fixture("live"), "", "silent at first");
    // Playwright's own calls count as the person's for some seconds: the page moves it
    // by itself once the browser says there is no evidence of a person any more.
    await page.evaluate(() => {
      const w = window as never as { fixture: { call: (...args: unknown[]) => void }; moved?: boolean };
      w.moved = false;
      const timer = setInterval(() => {
        if (navigator.userActivation?.isActive) return;
        clearInterval(timer);
        w.fixture.call("goTo", 3);
        w.moved = true;
      }, 50);
    });
    await page.waitForTimeout(8000);
    assert.equal(await page.evaluate(() => (window as never as { moved?: boolean }).moved), true, "the browser still says there is a person");
    assert.equal((await state()).value, 3);
    assert.equal(await fixture("live"), "", "a page that moves it by itself is silent");
    const [x, y] = await middle();
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) { await page.mouse.move(x - i * 20, y); await page.waitForTimeout(8); }
    assert.equal(await fixture("live"), "", "not while it moves");
    await page.mouse.up();
    await rest();
    const { value } = await state();
    assert.equal(await fixture("live"), `Slide ${value + 1}, ${value + 1} of 20`);
    await page.mouse.wheel(120, 0); await page.waitForTimeout(120);
    await rest();
    const turned = (await state()).value;
    assert.equal(await fixture("live"), `Slide ${turned + 1}, ${turned + 1} of 20`);
    await fixture("focus", turned);
    await page.keyboard.press("ArrowRight");
    await rest();
    assert.equal(await fixture("live"), `Slide ${turned + 1}, ${turned + 1} of 20`, "the focus tells of a key");
  });
  await check("a11y: a page's own button is a person's, and a loop says the real position and total", async () => {
    await mount({ count: 20, loop: true });
    await page.evaluate(() => { document.getElementById("after")!.onclick = () => (window as never as { fixture: { call: (name: string) => void } }).fixture.call("prev"); });
    await page.click("#after");
    await rest();
    assert.equal(await fixture("live"), "Slide 20, 20 of 20");
    const labels = await fixture<Array<[string]>>("labels");
    assert.ok(labels.some(([label]) => label === "Slide 20, 20 of 20") && labels.some(([label]) => label === "Slide 1, 1 of 20"));
  });
  for (const [label, options] of [["snap on", {}], ["snap off", { snap: false }], ["uncontained", { variant: "uncontained" }], ["full-screen, snap off", { variant: "full-screen", snap: false }]] as const) await check(`a11y: a swipe is announced once when it has come to rest, ${label}`, async () => {
    const vertical = label.startsWith("full-screen");
    await mount({ count: 60, initialSlide: 5, height: 340, ...options });
    await fixture("hear");
    await fixture("turns", swiped(1, (delta) => [delta]), { vertical });
    assert.deepEqual(await fixture("heard"), [], "not while it moves");
    await page.waitForTimeout(250);
    await rest();
    await page.waitForTimeout(400);
    const { value } = await state();
    assert.deepEqual(await fixture("heard"), [`Slide ${value + 1}, ${value + 1} of 60`]);
    assert.equal(await page.evaluate(() => document.querySelector("[aria-busy]")), null);
    // Another is said too, and one that stops for less than 120 ms is one.
    for (const at of [90_000, 90_060]) {
      await fixture("turns", Array.from({ length: 12 }, (_, i) => [at + i * 4, 25]), { vertical });
      if (at === 90_000) await page.waitForTimeout(40);
    }
    await page.waitForTimeout(650);
    await rest();
    await page.waitForTimeout(300);
    assert.equal((await fixture<string[]>("heard")).length, 2);
  });
  await check("a11y: busy while the window changes under a drag, and never at rest", async () => {
    await mount({ count: 40 });
    assert.equal(await fixture("busy"), false);
    const [x, y] = await middle();
    await page.mouse.move(x + 200, y);
    await page.mouse.down();
    for (let i = 1; i <= 25; i++) await page.mouse.move(x + 200 - i * 20, y);
    assert.equal(await fixture("busy"), true);
    await page.mouse.up();
    await rest();
    assert.equal(await fixture("busy"), false);
    await fixture("focus", (await state()).mounted[0]!);
    await page.keyboard.press("ArrowRight");
    await fixture("call", "goTo", 30);
    await page.waitForTimeout(80);
    assert.equal(await fixture("busy"), false, "not over the slide a reader is on");
    await rest();
  });
  await check("a11y: the carousel adds no control and no list of its own", async () => {
    await mount({ count: 40 });
    assert.deepEqual(await fixture("added"), [".mtrl-carousel__scroller", "[aria-live]"]);
  });

  // ── The same slide through a change ───────────────────────
  for (const rtl of [false, true]) for (const loop of [false, true]) {
    const label = `${rtl ? "rtl" : "ltr"}${loop ? " loop" : ""}`;
    await check(`keeps: a slide put in or taken out before, on and after the current one, ${label}`, async () => {
      await mount({ count: 30, rtl, loop });
      await fixture("call", "goTo", 12);
      await rest();
      const start = (now: State, at: number) => rtl ? now.box.width - now.bands[at]![1] : now.bands[at]![0];
      const at = start(await state(), 12);
      const title = (i: number) => page.evaluate((i) => (window as never as { fixture: { content: (i: number) => HTMLElement } }).fixture.content(i)?.querySelector("p")?.textContent, i);
      const steps: Array<[string, unknown[], number, number | null]> = [
        ["addSlide", [{ title: "before" }, 3], 13, 13], ["addSlide", [{ title: "on" }, 13], 14, 13], ["addSlide", [{ title: "after" }, 20], 14, 13],
        ["removeSlide", [0], 13, 13], ["removeSlide", [25], 13, 13], ["removeSlide", [12], 12, 13], ["removeSlide", [12], 12, 14],
      ];
      let previous = 12;
      for (const [method, args, value, content] of steps) {
        await fixture("reset");
        await fixture("api", method, ...args);
        await rest();
        const now = await state();
        assert.equal(now.value, value, `${method} ${JSON.stringify(args)}`);
        assert.deepEqual(now.changes, value === previous ? [] : [value]);
        assert.ok(Math.abs(start(now, value) - at) < 1, `${method}: ${start(now, value)} from ${at}`);
        assert.equal(await title(value), String(content), `${method} ${JSON.stringify(args)}: the slide that is shown`);
        previous = value;
      }
    });
    await check(`keeps: the slide at the first and last stop, between them and while it moves, through a resize, ${label}`, async () => {
      for (const at of [0, 17, 29]) {
        await mount({ count: 30, rtl, loop, width: 720 });
        await fixture("call", "goTo", at);
        await rest();
        await fixture("reset");
        for (const width of [520, 980, 333.3, 720]) {
          await fixture("size", width);
          await rest();
          const now = await state();
          assert.deepEqual([now.value, now.changes], [at, []], `${width}`);
          const band = now.bands[at]!;
          const from = rtl ? now.box.width - band[1] : band[0], to = rtl ? band[0] : now.box.width - band[1];
          assert.ok(Math.min(Math.abs(from), Math.abs(from - 16)) < 1 || (at === 29 && Math.abs(to - 16) < 1), `${at} at ${width}: ${band}`);
        }
      }
      // On its way to a slide: it goes on to it, reported once.
      await mount({ count: 30, rtl, loop, width: 720 });
      await fixture("call", "goTo", 9);
      await page.waitForTimeout(90);
      await fixture("size", 520);
      await page.waitForTimeout(40);
      assert.ok(await page.evaluate(() => true));
      await rest();
      const went = await state();
      assert.deepEqual([went.value, went.changes], [9, [9]]);
      const wentFrom = rtl ? went.box.width - went.bands[9]![1] : went.bands[9]![0];
      assert.ok(Math.abs(wentFrom - 16) < 1, `goTo 9 after resize: ${wentFrom}`);
      // Under a hand: the next move adds its own travel and no more.
      await mount({ count: 30, rtl, loop, variant: "uncontained", width: 720 });
      await fixture("call", "goTo", 5);
      await rest();
      const { box } = await state();
      const x = box.x + (rtl ? box.width - 300 : 300);
      await page.mouse.move(x, box.y + 20);
      await page.mouse.down();
      const way = rtl ? 1 : -1;
      for (let i = 1; i <= 10; i++) await page.mouse.move(x + way * i * 10, box.y + 20);
      const before = (await state()).bands[6]!;
      await fixture("size", 600);
      await page.waitForTimeout(60);
      const resized = await state();
      await page.mouse.move(x + way * 120, box.y + 20);
      const after = await state();
      assert.equal(after.dragging, "true");
      const [edge, other] = rtl ? [resized.box.width - resized.bands[6]![1], after.box.width - after.bands[6]![1]] : [resized.bands[6]![0], after.bands[6]![0]];
      assert.ok(Math.abs(edge - (rtl ? box.width - before[1] : before[0])) < 1, `the resize moved it: ${before} ${resized.bands[6]}`);
      assert.ok(Math.abs(edge - other - 20) < 1.5, `20 px of pointer moved ${edge - other}`);
      await page.mouse.up();
    });
  }
  await check("keeps: under zoom, at 10,000 slides, through a resize, an insertion and a removal", async () => {
    for (const zoom of [0.5, 1.5]) {
      await mount({ count: 10000, zoom, width: 720 / zoom });
      await fixture("call", "goTo", 7000);
      await rest();
      await fixture("reset");
      await fixture("size", 520 / zoom);
      await rest();
      assert.deepEqual([(await state()).value, (await state()).changes], [7000, []]);
      await fixture("api", "addSlides", [{ title: "a" }, { title: "b" }], 10);
      await rest();
      assert.equal((await state()).value, 7002);
      await fixture("api", "removeSlide", 9000);
      await fixture("api", "removeSlide", 0);
      await rest();
      const now = await state();
      assert.equal(now.value, 7001);
      const band = now.bands[7001]!;
      assert.ok(Math.abs(band[0]) < 1 || Math.abs(band[0] - 16 * zoom) < 1, `${zoom}: ${band}`);
      assert.ok(now.mounted.length <= 18, `${now.mounted.length}`);
    }
  });

  // ── What takes over a movement ────────────────────────────
  await check("takes over: the first frame of a drag leaps by the pointer's travel since the press", async () => {
    await mount({ variant: "uncontained" });
    const { box, bands } = await state();
    await page.mouse.move(box.x + 400, box.y + 20);
    await page.mouse.down();
    for (const at of [2, 7]) await page.mouse.move(box.x + 400 - at, box.y + 20);
    await page.waitForTimeout(40);
    const leap = bands["1"]![0] - (await state()).bands["1"]![0];
    await page.mouse.up();
    await rest();
    console.log(`${name}: the first frame of a drag leaps ${leap} px, for 7 px of pointer`);
    assert.ok(Math.abs(leap - 7) < 0.6, `${leap}`);
  });
  for (const variant of ["hero", "hero-center", "full-screen"]) await check(`a hard fling in ${variant}: where it lands`, async () => {
    const landed: Record<string, number[]> = { engine: [] };
    const hands: number[] = [], wanted: number[] = [];
    // A busy page delivers the samples late, and the hand can be under a throw's 400 px/s: again then, at most three times.
    for (const which of ["engine"]) for (const travel of [60, 160, 260]) for (let stroke = 1; stroke <= 3; stroke++) {
      const vertical = variant === "full-screen";
      await mount({ variant, width: 560, height: 340, initialSlide: 5, ...(variant === "full-screen" ? {} : { itemWidth: 420 }) });
      await page.waitForTimeout(150);
      const { box } = await state();
      const [x, y] = [box.x + box.width / 2 + (vertical ? 0 : 130), box.y + (vertical ? box.height - 30 : 20)];
      await strokes([x, y], vertical ? [x, y - travel] : [x - travel, y], 4, 4);
      const hand = await deliveredHand(vertical ? "y" : "x");
      await page.waitForTimeout(1200);
      console.log(`${name}: ${variant}, ${travel} px, stroke ${stroke}: the hand delivered is ${hand.toFixed(0)} px/s`);
      if (hand < 400 && stroke < 3) continue;
      hands.push(hand);
      // A throw goes one slide. Slower, it is the nearest stop: only 260 px is past half a slide.
      wanted.push(hand >= 400 || travel === 260 ? 6 : 5);
      landed[which]!.push((await state()).value);
      break;
    }
    console.log(`${name}: ${variant} from slide 5, flung by 60, 160 and 260 px: ${landed.engine}`);
    assert.deepEqual(landed.engine, wanted, `${landed.engine}, wanted ${wanted} for hands of ${hands.map((hand) => hand.toFixed(0))} px/s`);
  });

  // ── Every way a press ends ────────────────────────────────
  const grip = async (): Promise<[number, number]> => {
    const { box } = await state();
    const [x, y] = [box.x + 420, box.y + 20];
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 6; i++) { await page.mouse.move(x - i * 22, y); await page.waitForTimeout(8); }
    const now = await state();
    assert.equal(now.dragging, "true");
    assert.ok(now.held, "a drag has the pointer");
    return [x - 132, y];
  };
  /** The drag is over: at rest on a stop, the pointer free, and no move drags the strip. */
  const over = async (label: string, at: [number, number], lifted = false) => {
    await rest();
    const ended = await state();
    assert.equal(ended.dragging, null, `${label}: still dragging`);
    assert.ok(!ended.held, `${label}: the pointer is not released`);
    const start = ended.bands[ended.value]![0];
    assert.ok(Math.abs(start) < 1 || Math.abs(start - 16) < 1, `${label}: slide ${ended.value} at ${start}, not on a stop`);
    if (!lifted) return ended;
    await page.mouse.move(at[0] - 60, at[1]);
    await page.mouse.move(at[0] - 160, at[1]);
    await rest();
    assert.equal((await state()).place, ended.place, `${label}: a later move drags the strip`);
    return ended;
  };
  await check("ends: a release the engine never sees", async () => {
    await mount();
    const at = await grip();
    await fixture("swallowUp");
    await page.mouse.up();
    await page.mouse.move(at[0] - 10, at[1]);
    await over("no pointerup", at, true);
  });
  await check("ends: a release the strip and its capture never see, with the pointer elsewhere on the page", async () => {
    await mount();
    const at = await grip();
    // Nothing about the lift or the capture reaches the engine.
    await fixture("unsee", "pointerup", "lostpointercapture");
    await page.mouse.move(at[0], at[1] + 400);
    await page.mouse.up();
    await page.mouse.move(at[0] - 20, at[1] + 420);
    await over("elsewhere", at, true);
    assert.deepEqual(await fixture("leftOver"), [], "both were hidden");
  });
  for (const side of ["left", "top"]) await check(`ends: a release outside the window, on the ${side}`, async () => {
    await mount();
    const at = await grip();
    await page.mouse.move(side === "left" ? -24 : at[0], side === "left" ? at[1] : -24);
    await page.mouse.up();
    await page.mouse.move(at[0] + 40, at[1] + 300);
    await over("outside", at, true);
  });
  await check("ends: the primary button of a chord", async () => {
    await mount();
    const at = await grip();
    await page.mouse.down({ button: "right" });
    await page.mouse.up({ button: "left" });
    await page.mouse.move(at[0] - 20, at[1]);
    await page.mouse.move(at[0] - 120, at[1]);
    const held = await over("chord", at);
    await page.mouse.move(at[0] - 220, at[1]);
    await rest();
    assert.equal((await state()).place, held.place);
    await page.mouse.up({ button: "right" });
  });
  for (const way of ["lose", "cancel", "hide"]) await check(`ends: ${way}`, async () => {
    await mount();
    const at = await grip();
    await fixture(way);
    // A lost capture is told with the pointer's next event.
    if (way === "lose") await page.mouse.move(at[0] - 1, at[1]);
    const ended = await over(way, at);
    await page.mouse.move(at[0] - 80, at[1]);
    await rest();
    assert.equal((await state()).place, ended.place);
    await page.mouse.up();
    await rest();
    assert.equal((await state()).value, ended.value);
  });
  // Recorded throws: the last samples, the end's, and the pointerup's time. Chrome on macOS sends
  // the lost capture first, then a move with the button up, then the pointerup. A2 came in the usual order.
  type Step = [type: string, time: number, x: number, buttons: number];
  interface Thrown { released: number; place: string; dragging: string | null; clicked: number; rested: number; last: number | null }
  const recorded: Record<string, { samples: Array<[number, number]>; end: [number, number]; up: number }> = {
    A1: { samples: [[3420.2, 886.18], [3457.5, 551.82], [3487.6, 229.10]], end: [3510, 7.73], up: 3517.5 },
    A2: { samples: [[5355, 276.04], [5392.6, 718.97], [5422.9, 1129.16]], end: [5431.6, 1129.16], up: 5431.6 },
    A3: { samples: [[7860, 756.91], [7889.7, 1113.04], [7920.1, 1346.04]], end: [7930, 1369.996], up: 7935.1 },
    B1: { samples: [[1502.7, 758.33], [1540.1, 409.89], [1570.2, 117.07]], end: [1600.1, -71.97], up: 1611.5 },
    B2: { samples: [[3437.8, 273.36], [3468.1, 411.39], [3505.1, 793.22]], end: [3528.5, 993.875], up: 3535.6 },
    B3: { samples: [[5200.1, 379.81], [5237.6, 923.98], [5267.8, 1361.54]], end: [5290.1, 1607.6], up: 5297.5 },
  };
  const thrown = async (events: Step[]): Promise<Thrown> => {
    await mount({ count: 200, loop: true });
    return fixture<Thrown>("sequence", events);
  };
  const moves = (samples: Array<[number, number]>): Step[] => samples.map(([time, x]) => ["pointermove", time, x, 1]);
  const pages = (value: number) => Math.min(value, 200 - value);
  for (const [label, { samples, end: [time, x], up }] of Object.entries(recorded)) await check(`lost: ${label} is the throw of the usual order, and not a click`, async () => {
    const drag = moves(samples);
    const usual = await thrown([...drag, ["pointermove", time, x, 1], ["pointerup", time, x, 0]]);
    assert.ok(pages(usual.rested) >= 10, `thrown ${pages(usual.rested)} slides`);
    assert.deepEqual([usual.clicked, usual.rested, usual.last], [usual.released, usual.released, usual.released]);
    const ends: Record<string, Step[]> = {
      capture: [["lostpointercapture", time, x, 0], ["pointermove", time, x, 0], ["pointerup", up, x, 0]],
      button: [["pointermove", time, x, 0], ["pointerup", up, x, 0]],
      after: [["pointermove", time, x, 1], ["pointerup", time, x, 0], ["lostpointercapture", time, x, 0]],
    };
    for (const [how, end] of Object.entries(ends)) assert.deepEqual(await thrown([...drag, ...end]), usual, how);
  });
  await check("lost: a hand held still rests on the nearest stop, and one that moves is thrown by a blur or a hidden page", async () => {
    const drag = moves(recorded.B2!.samples);
    const near = await thrown([...drag, ["pointercancel", 3510, 793.22, 0]]);
    assert.ok(pages(near.released) <= 3, `${near.released}`);
    for (const type of ["lostpointercapture", "pointermove", "blur", "visibilitychange"]) {
      for (const hold of [101, 115, 235]) {
        const held = await thrown([...drag, [type, 3505.1 + hold, 793.22 + 5, 0]]);
        assert.deepEqual([held.released, held.place], [near.released, near.place], `${type}, held still for ${hold} ms`);
      }
    }
    for (const type of ["blur", "visibilitychange"]) {
      const got = await thrown([...drag, [type, 3528.5, 0, 0], ["pointerup", 3535.6, 993.875, 0]]);
      assert.ok(pages(got.rested) >= 10, `${type}: ${got.rested}`);
      assert.deepEqual(got, await thrown([...drag, ["pointerup", 3528.5, 793.22, 0]]), type);
    }
  });
  // Replays of them whose end came more than the window after the last pressed move: [time, x], the press first.
  const late: Record<string, { samples: Array<[number, number]>; end: [number, number]; up: number }> = {
    "A1 7": { samples: [[0, 902], [148.7, 902], [183.6, 568], [214.8, 245]], end: [315.2, 24], up: 334.9 },
    "A1 52": { samples: [[0, 902], [150.7, 902], [182.5, 568], [210.6, 245]], end: [324.3, 24], up: 334 },
    "A3 1": { samples: [[0, 773], [162.6, 773], [185.9, 1129], [218.3, 1362]], end: [322.9, 1386], up: 334.2 },
    "B2 46": { samples: [[0, 289], [143.5, 289], [171.4, 427], [207.9, 809]], end: [320.4, 1010], up: 336.2 },
    "B3 43": { samples: [[0, 396], [145.8, 396], [181, 940], [211.3, 1378]], end: [313, 1624], up: 330.8 },
  };
  for (const [label, { samples, end: [time, x], up }] of Object.entries(late)) await check(`lost: late, ${label} is the throw of the usual order, and not a click`, async () => {
    const drag: Step[] = [["pointerdown", ...samples[0]!, 1], ...moves(samples.slice(1))];
    const usual = await thrown([...drag, ["pointermove", time, x, 1], ["pointerup", time, x, 0]]);
    const cancelled = await thrown([...drag, ["pointercancel", time, x, 0]]);
    assert.ok(pages(usual.released) > pages(cancelled.released), `thrown to ${usual.released}, at ${cancelled.released} without`);
    for (const how of ["lostpointercapture", "pointermove"]) assert.deepEqual(await thrown([...drag, [how, time, x, 0], ["pointermove", time, x, 0], ["pointerup", up, x, 0]]), usual, how);
  });
  await check("lost: a mouse that moves when its capture is taken is thrown", async () => {
    await mount();
    const [x, y] = await middle();
    await page.mouse.move(x + 200, y);
    await page.mouse.down();
    for (let i = 1; i <= 3; i++) { await page.mouse.move(x + 200 - i * 40, y); await page.waitForTimeout(8); }
    await fixture("lose");
    await page.mouse.move(x + 70, y);
    const { value, dragging } = await state();
    await page.mouse.up();
    await rest();
    assert.ok(value >= 1, `${value}`);
    assert.deepEqual([dragging, (await state()).value], [null, value]);
  });
  if (name === "chromium") await check("lost: the browser's own lost capture, a move with the button up, then its pointerup", async () => {
    await mount({ count: 200 });
    const { box } = await state();
    const [x, y] = [Math.round(box.x + 600), Math.round(box.y + 20)];
    const cdp = await page.context().newCDPSession(page);
    const mouse = (type: "mouseMoved" | "mousePressed" | "mouseReleased", at: number, buttons: number) =>
      cdp.send("Input.dispatchMouseEvent", { type, x: at, y, buttons, button: type === "mouseMoved" && !buttons ? "none" : "left", clickCount: type === "mouseMoved" ? 0 : 1 });
    await page.evaluate(() => {
      const order: string[] = [];
      Object.assign(window, { order });
      for (const type of ["lostpointercapture", "pointermove", "pointerup", "click"]) addEventListener(type, (event) => order.push(`${type} ${(event as PointerEvent).buttons}`), true);
    });
    await mouse("mouseMoved", x, 0);
    await mouse("mousePressed", x, 1);
    for (let i = 1; i <= 6; i++) await mouse("mouseMoved", x - i * 8, 1);
    await mouse("mouseMoved", x - 64, 0);
    const { value } = await state();
    await mouse("mouseReleased", x - 64, 0);
    await rest();
    assert.deepEqual(await page.evaluate(() => (window as never as { order: string[] }).order.slice(-4)), ["lostpointercapture 0", "pointermove 0", "pointerup 0", "click 0"]);
    assert.ok(value >= 1, `${value}`);
    assert.equal((await state()).value, value, "the click went through");
  });
  // Native clicks, on the slide that was dragged: an end without a pointerup, of a hand held still, then the mouse's own.
  for (const way of ["lose", "buttonUp", "blur", "hide"]) await check(`lost: ${way}, held still: the drag's own click does not select, and the next does`, async () => {
    await mount();
    const { box, bands } = await state();
    const [x, y] = [Math.round(box.x + bands["1"]![0] + 100), Math.round(box.y + 20)];
    await fixture("clicks");
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 4; i++) await page.mouse.move(x - i * 10, y);
    assert.equal((await state()).dragging, "true");
    await page.waitForTimeout(200);
    await fixture(way);
    // A lost capture is told with the pointer's next event.
    if (way === "lose") await page.mouse.move(x - 41, y);
    assert.equal((await state()).dragging, null);
    await page.mouse.up();
    await rest();
    // WebKit's is on the strip, as it was the strip's pointer.
    assert.deepEqual(await fixture("told"), { on: [name === "webkit" ? -1 : 1], reached: 0 });
    assert.equal((await state()).value, 0);
    await page.mouse.click(x, y);
    await rest();
    assert.equal((await state()).value, 1, "the next click");
  });
  for (const way of ["buttonUp", "blur", "hide"]) await check(`lost: ${way}: a press that did not drag still clicks`, async () => {
    await mount();
    const { box, bands } = await state();
    const [x, y] = [Math.round(box.x + bands["1"]![0] + 100), Math.round(box.y + 20)];
    await fixture("clicks");
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.waitForTimeout(200);
    await fixture(way);
    await page.mouse.up();
    await rest();
    assert.deepEqual(await fixture("told"), { on: [1], reached: 1 });
    assert.equal((await state()).value, 1);
  });
  // The native click of that end, on the item itself: after a throw it stops at the viewport, after a press it selects.
  if (name === "chromium") for (const throws of [true, false]) await check(`lost: the browser's own click after ${throws ? "a throw does not reach its slide" : "a press that did not drag does"}`, async () => {
    await mount({ count: 200 });
    const { box, bands } = await state();
    const [x, y] = [Math.round(box.x + (throws ? 150 : bands["1"]![0] + 40)), Math.round(box.y + 20)];
    const cdp = await page.context().newCDPSession(page);
    const mouse = (type: "mouseMoved" | "mousePressed" | "mouseReleased", at: number, buttons: number) =>
      cdp.send("Input.dispatchMouseEvent", { type, x: at, y, buttons, button: type === "mouseMoved" && !buttons ? "none" : "left", clickCount: type === "mouseMoved" ? 0 : 1 });
    await page.evaluate(() => {
      const clicks = { on: [] as Array<string | undefined>, reached: 0 };
      Object.assign(window, { clicks });
      addEventListener("click", (event) => clicks.on.push(((event.target as Element).closest(".mtrl-carousel__item") as HTMLElement | null)?.dataset.index), true);
      for (const item of document.querySelectorAll(".mtrl-carousel__item")) item.addEventListener("click", () => { clicks.reached++; });
    });
    await mouse("mouseMoved", x, 0);
    await mouse("mousePressed", x, 1);
    if (throws) for (let i = 1; i <= 6; i++) await mouse("mouseMoved", x - i * 8, 1);
    const at = throws ? x - 64 : x - 2;
    await Promise.all([mouse("mouseMoved", at, 0), mouse("mouseReleased", at, 0)]);
    await rest();
    const clicks = await page.evaluate(() => (window as never as { clicks: { on: string[]; reached: number } }).clicks);
    assert.deepEqual(clicks, { on: [throws ? "0" : "1"], reached: throws ? 0 : 1 });
    const { value } = await state();
    if (throws) assert.ok(value >= 1, `${value}`);
    else assert.equal(value, 1);
  });
  await check("ends: goTo frees the pointer, and destroy does", async () => {
    await mount();
    const at = await grip();
    await fixture("call", "goTo", 5);
    await over("goTo", at);
    await page.mouse.up();
    await mount();
    await grip();
    assert.ok((await state()).held);
    await fixture("call", "destroy");
    assert.ok(!(await state()).held, "destroy keeps the pointer");
    await page.mouse.up();
  });
  for (const [label, init] of Object.entries({
    "the right button": { button: 2, buttons: 2 }, "the middle button": { button: 1, buttons: 4 },
    "a control click": { ctrlKey: true }, "a second finger": { pointerType: "touch", isPrimary: false },
  })) await check(`ends: ${label} starts nothing`, async () => {
    await mount();
    const before = await state();
    await fixture("press", init);
    const after = await state();
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    assert.equal(after.place, before.place);
    assert.equal(after.dragging, null);
  });
  await check("ends: a trusted right press and a trusted control press start nothing", async () => {
    await mount();
    const [x, y] = [420, 70];
    const before = await state();
    for (const [button, key] of [["right", null], ["left", "Control"]] as const) {
      await page.mouse.move(x, y);
      if (key) await page.keyboard.down(key);
      await page.mouse.down({ button });
      await page.mouse.move(x - 60, y, { steps: 4 });
      await page.mouse.move(x - 120, y, { steps: 4 });
      const now = await state();
      assert.equal(now.place, before.place, `${button} ${key}`);
      await page.mouse.up({ button });
      if (key) await page.keyboard.up(key);
      await page.keyboard.press("Escape");
      await fixture("call", "goTo", 0);
      await rest();
    }
  });
  for (const part of ["img", "p[draggable]", "p:not([draggable])"]) await check(`ends: a drag that starts on ${part} in a slide is the strip's, and ends with the release`, async () => {
    await mount({ media: true });
    const target = page.locator(`.mtrl-carousel__item[data-index="1"] ${part}`);
    const box = (await target.boundingBox())!;
    const [x, y] = [box.x + 40, box.y + box.height / 2];
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 10; i++) { await page.mouse.move(x - i * 12, y); await page.waitForTimeout(10); }
    const now = await state();
    assert.equal(now.dragging, "true", "the strip follows");
    assert.equal(now.selection, "", "text is selected");
    await page.mouse.up();
    await over(part, [x - 120, y], true);
    assert.equal((await state()).selection, "");
  });
  await check("ends: the browser's own drag of a slide's picture or text is refused", async () => {
    await mount({ media: true });
    const answers: boolean[] = [];
    for (const part of ["img", "p[draggable]"]) answers.push(await fixture<boolean>("dragstart", part));
    assert.deepEqual(answers, [true, true]);
  });
  for (const count of [8, 40, 200]) for (const rtl of [false, true]) await check(`flicks: a mouse's at 45, 60 and 75 degrees throw as one along the strip, ${count} slides ${rtl ? "rtl" : "ltr"}`, async () => {
    for (const speed of [1000, 2500, 8000]) {
      const landed: Record<number, number[]> = {};
      for (const angle of [0, 45, 60, 75]) {
        await mount({ count, rtl, initialSlide: 2 });
        landed[angle] = await fixture<number[]>("flick", { speed, angle });
      }
      for (const angle of [45, 60, 75]) {
        const [released, rested] = landed[angle]!;
        assert.equal(released, rested, `${speed} at ${angle}: the landing is told at the release`);
        assert.ok(rested! > 2, `${speed} at ${angle}: ${rested}, along the strip ${landed[0]}`);
        // The browser's clock is not exact: a throw near a page's edge can land one off.
        assert.ok(Math.abs(rested! - landed[0]![1]!) <= (speed === 8000 ? 2 : 1), `${speed} at ${angle}: ${rested}, along the strip ${landed[0]}`);
      }
    }
  });
  await check("flicks: a trusted mouse's at 60 degrees drags, and throws", async () => {
    for (let stroke = 1; stroke <= 3; stroke++) {
      await mount({ initialSlide: 2 });
      const { box } = await state();
      const [x, y] = [box.x + 420, box.y + 20];
      await page.mouse.move(x, y);
      await page.mouse.down();
      for (let i = 1; i <= 6; i++) { await page.mouse.move(x - i * 17, y + i * 29); await page.waitForTimeout(6); }
      assert.equal((await state()).dragging, "true");
      await page.mouse.up();
      const released = (await state()).value;
      const hand = await deliveredHand("x");
      console.log(`${name}: a mouse at 60 degrees, stroke ${stroke}: the hand delivered is ${hand.toFixed(0)} px/s along the strip`);
      await rest();
      assert.equal((await state()).value, released);
      // Under a throw's 400 px/s, as on a busy page, 102 px is short of half a slide.
      assert.ok(hand >= 400 ? released > 2 : released === 2, `${released} for ${hand} px/s`);
      if (hand >= 400) break;
    }
  });
  await check("flicks: a finger across is the page's", async () => {
    await mount({ initialSlide: 2 });
    for (const angle of [60, 75]) assert.deepEqual(await fixture("flick", { speed: 2500, angle, pointerType: "touch" }), [2, 2]);
  });
  await check("catch: a mouse that stops a moving strip and lifts does not go to the slide under it", async () => {
    const rows: Record<string, { under: number; lead: number; rested: number }> = {};
    for (const which of ["engine"]) {
      await mount({ count: 200 });
      const { box } = await state();
      await page.mouse.move(box.x + 450, box.y + 20);
      await fixture("call", "goTo", 20);
      await page.waitForTimeout(110);
      await page.mouse.down();
      await page.waitForTimeout(80);
      const { bands } = await state();
      const shown = Object.entries(bands);
      const under = Number(shown.find(([, [from, to]]) => from <= 450 && to >= 450)?.[0] ?? -1);
      const lead = Number(shown.reduce((best, slide) => Math.abs(slide[1][0]) < Math.abs(best[1][0]) ? slide : best)[0]);
      await page.mouse.up();
      await page.waitForTimeout(1500);
      await rest();
      rows[which] = { under, lead, rested: (await state()).value };
    }
    console.log(`${name}: a mouse press on a strip on its way to slide 20, lifted in place: ${JSON.stringify(rows)}`);
    const { under, lead, rested } = rows.engine!;
    assert.ok(Math.abs(rested - lead) <= 1 && rested < 20, JSON.stringify(rows.engine));
    assert.ok(under < 0 || under === lead || rested !== under, JSON.stringify(rows.engine));
  });
  for (const variant of ["multi-browse", "uncontained"]) await check(`catch: a finger that stops a moving strip in place selects nothing more, ${variant}`, async () => {
    const context = await page.context().browser()!.newContext({ viewport: { width: 1200, height: 800 }, hasTouch: true });
    try {
      const touched = await context.newPage();
      await touched.goto(page.url());
      await touched.waitForFunction(() => (window as never as { ready?: boolean }).ready);
      const there = on(touched);
      const rows: string[] = [];
      // Between two slides it is on none: again, a little later.
      for (let wait = 60; rows.length < 3 && wait < 700; wait += 67) {
        await there("mount", { count: 200, variant });
        await there("hear");
        // With no focus of a mouse's press: the slide the finger is on must not have it already.
        const thrown = there("flick", { speed: 8000, angle: 0 });
        await touched.waitForTimeout(80 + wait);
        const { box } = await there<State>("state");
        await touched.touchscreen.tap(box.x + 480, box.y + 20);
        await thrown;
        await there("rest");
        const tap = await there<{ under: number; lead: number; going: number; told: number; value: number; place: string; refused: boolean }>("finger");
        if (tap.under < 0) continue;
        const now = await there<State>("state");
        const told = now.changes.slice(tap.told);
        const said = JSON.stringify({ ...tap, place: undefined, rested: now.value, told, focused: now.focused });
        rows.push(said);
        assert.ok(tap.refused, said);
        assert.ok(tap.under !== tap.value && Math.abs(tap.value - tap.lead) <= 1, said);
        const one = tap.value === tap.going ? [] : [tap.value];
        assert.deepEqual([now.value, told, now.focused], [tap.value, one, tap.under], said);
        if (variant === "uncontained") assert.equal(now.place, tap.place, said);
        const name = `Slide ${now.value + 1}, ${now.value + 1} of 200`;
        assert.deepEqual(await there<string[]>("heard"), [name], said);
        // The next one, on a strip at rest, selects the slide, which has the focus already.
        const [from, to] = now.bands[String(tap.under)]!;
        await touched.touchscreen.tap(now.box.x + (from + Math.min(to, now.box.width)) / 2, now.box.y + 20);
        await there("rest");
        assert.deepEqual((await there<State>("state")).changes.slice(tap.told), [...one, tap.under], said);
      }
      assert.equal(rows.length, 3);
      console.log(`${name}: a finger that stops a thrown strip in place, ${variant}: ${rows.join(" ")}`);
    } finally { await context.close(); }
  });
  await check("ends: a pan across the page's axis and a press short of a drag take no pointer", async () => {
    await mount();
    const [x, y] = await middle();
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x - 4, y);
    assert.ok(!(await state()).held);
    await page.mouse.move(x - 4, y + 60);
    const now = await state();
    assert.deepEqual([now.held, now.dragging], [false, null]);
    // A mouse does not pan the page: from the slop on along the strip it drags.
    await page.mouse.move(x - 60, y + 80);
    const dragged = await state();
    assert.deepEqual([dragged.held, dragged.dragging], [true, "true"]);
    await page.mouse.up();
  });

  for (const rtl of [false, true]) for (const padding of [undefined, 0, 24]) {
    const direction = rtl ? "rtl" : "ltr";
    await check(`uncontained end inset: ${direction}, padding ${padding ?? "default"}`, async () => {
      const count = 12;
      await mount({ variant: "uncontained", rtl, count, padding, width: 720 });
      const first = await state();
      const [a, b] = [first.bands["0"]!, first.bands["1"]!];
      const leading = rtl ? first.box.width - a[1] : a[0];
      const gap = rtl ? a[0] - b[1] : b[0] - a[1];
      const block = await fixture<number[]>("blockInsets");
      await fixture("call", "goTo", count - 1);
      await rest();
      const last = await state();
      const edge = last.bands[count - 1]!;
      const trailing = rtl ? edge[0] : last.box.width - edge[1];
      const measured = [leading, trailing, gap, ...block].map(value => Math.round(value * 100) / 100);
      console.log(`${name} uncontained end inset ${direction} ${padding ?? "default"}: ${JSON.stringify(measured)}`);
      assert.equal(last.value, count - 1);
      assert.deepEqual(measured, [padding ?? 16, padding ?? 0, 8, 8, 8],
        "leading, trailing, gap, top, bottom (px)");
    });
  }

  // ── The ends are hard ─────────────────────────────────────
  for (const variant of ["multi-browse", "uncontained", "hero", "hero-center"]) for (const width of [560, 900]) for (const rtl of [false, true]) {
    await check(`bounds: no frame past an end, ${variant} ${width} ${rtl ? "rtl" : "ltr"}`, async () => {
      const count = 12, way = rtl ? 1 : -1;
      const options = { variant, width, rtl, count, ...(variant.startsWith("hero") ? { itemWidth: 320 } : {}) };
      await mount({ ...options, snap: false });
      const inside = await fixture<{ first: number; last: number }>("inside", count);
      await mount(options);
      await fixture("ends", count);
      const flick = async (direction: number) => {
        const { box } = await state();
        const [x, y] = [box.x + box.width / 2, box.y + 20];
        await strokes([x - direction * 100, y], [x + direction * 150, y], 4, 3);
      };
      for (const [end, direction] of [[0, -way], [count - 1, way]] as const) {
        await fixture("call", "goTo", end);
        await rest();
        // Let go just short of the end, slower than a throw: the spring that swings past it.
        {
          const { box } = await state();
          const [x, y] = [box.x + box.width / 2, box.y + 20];
          await page.mouse.move(x, y);
          await page.mouse.down();
          await page.mouse.move(x - direction * 60, y, { steps: 3 });
          await page.waitForTimeout(150);
          for (let i = 1; i <= 19; i++) { await page.mouse.move(x - direction * (60 - i * 3), y); await page.waitForTimeout(6); }
          await page.mouse.up();
          await rest();
        }
        // Out from rest, then out of a movement on its way, then at the very edge.
        await flick(direction);
        await rest();
        await flick(-direction);
        for (let i = 0; i < 3; i++) await flick(direction);
        await rest();
        const { box } = await state();
        await page.mouse.move(box.x + box.width / 2, box.y + 20);
        for (let i = 0; i < 6; i++) { await page.mouse.wheel(direction * -120, 0); await page.mouse.wheel(direction * -22, 0); }
        await rest();
        await fixture("focus", (await state()).mounted[end ? (await state()).mounted.length - 1 : 0]!);
        await page.keyboard.press(end ? "End" : "Home");
        await page.keyboard.press(end === 0 ? (rtl ? "ArrowRight" : "ArrowLeft") : (rtl ? "ArrowLeft" : "ArrowRight"));
        await rest();
      }
      const seen = await fixture<{ first: number; last: number; frames: number }>("samples");
      assert.ok(seen.frames > 60, `${seen.frames} frames`);
      const trailing = variant === "uncontained" ? 0 : 16;
      assert.ok(Math.abs(inside.first - 16) < 0.6 && Math.abs(inside.last + trailing) < 0.6, JSON.stringify(inside));
      assert.ok(seen.first <= inside.first + 0.1, `the first slide was ${seen.first} from its edge, ${inside.first} in the bounds`);
      assert.ok(seen.last >= inside.last - 0.1, `the last slide was ${-seen.last} from its edge, ${-inside.last} in the bounds`);
    });
  }

  if (name === "chromium") {
    const cdp = await page.context().newCDPSession(page);
    const touch = async (from: [number, number], to: [number, number], steps: number, gap: number) => {
      const point = (x: number, y: number) => [{ x, y, id: 1, radiusX: 4, radiusY: 4, force: 1 }];
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: point(...from) });
      for (let i = 1; i <= steps; i++) {
        await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: point(from[0] + (to[0] - from[0]) * i / steps, from[1] + (to[1] - from[1]) * i / steps) });
        await page.waitForTimeout(gap);
      }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    await check("touch: an uncontained release slower than a throw", async () => {
      const rows: string[] = [];
      for (const gap of [40, 26, 18, 13]) {
        await mount({ variant: "uncontained", count: 60 });
        const [x, y] = await middle();
        await touch([x, y], [x - 80, y], 16, gap);
        const lifted = (await state()).bands["1"]![0];
        await page.waitForTimeout(1200);
        rows.push(`~${Math.round(5000 / gap)} px/s, ${(lifted - (await state()).bands["1"]![0]).toFixed(0)} px`);
      }
      console.log(`${name}: uncontained after a touch release: ${rows.join("; ")}`);
    });
    await check("touch: a finger across moves the strip, down moves the page, a tap selects", async () => {
      await mount();
      const [x, y] = await middle();
      await touch([x, y], [x - 160, y], 8, 12);
      await rest();
      const across = await state();
      assert.ok(across.value >= 1, `${across.value}`);
      assert.equal(across.pageY, 0);
      await touch([x, y + 100], [x, y - 60], 10, 16);
      await page.waitForTimeout(300);
      const down = await state();
      assert.ok(down.pageY > 40, `page ${down.pageY}`);
      assert.equal(down.value, across.value);
      await page.evaluate(() => scrollTo(0, 0));
      await rest();
      const now = await state();
      const next = String(now.value + 1);
      const tapped = now.bands[next]!;
      await fixture("reset");
      await page.touchscreen.tap(now.box.x + tapped[0] + 30, now.box.y + 20);
      await rest();
      assert.deepEqual((await state()).changes, [now.value + 1]);
    });
  }
  console.log(`${name}: ${passed} cases passed`);
};

try {
  for (const name of (process.env.ENGINES ?? "chromium").split(",")) {
    const browser = await ({ chromium, firefox, webkit } as Record<string, typeof chromium>)[name]!.launch();
    try {
      const context = await browser.newContext({ viewport: { width: 1200, height: 800 }, hasTouch: name === "chromium" });
      const page = await context.newPage();
      page.setDefaultTimeout(8000);
      page.on("pageerror", (error) => { failures++; console.log(name, "page error", error.message); });
      await page.goto(`http://127.0.0.1:${server.port}/`);
      await page.waitForFunction(() => (window as never as { ready?: boolean }).ready);
      await run(name, page);
    } finally { await browser.close(); }
  }
} finally { server.stop(true); }
console.log(failures ? `${failures} failures` : "no failures");
process.exit(failures ? 1 : 0);
