// test/pages/components/carousel/engine-parity/driver.ts
//
// A strip driven by a stream of events on a fake clock, and what it did: its
// decisions and its position after each event and each frame.
import type { Page } from "playwright";
import { css } from "./builds";
import type { Stream } from "./streams";

export const WIDTH = 1050;
export type Decision = { kind: string; hand: number; landing: number; position: number };
export interface Run { decisions: Decision[]; positions: number[]; captured: number; prevented: Record<number, boolean> }
export const html = (build: string) => `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/styles.css"><body style="margin:0;padding:20px"><div id="host"></div>
<script type="module">
await import("/${build}.js");
const BUILD = "${build.startsWith("engine") ? "engine" : build}";
// A synthetic pointer has no capture of its own.
const captured = new Set();
let step = -1, capturedAt = -1;
Element.prototype.setPointerCapture = function (id) { captured.add(id); if (capturedAt < 0) capturedAt = step; };
Element.prototype.hasPointerCapture = function (id) { return captured.has(id); };
Element.prototype.releasePointerCapture = function (id) { captured.delete(id); };
const real = { raf: window.requestAnimationFrame.bind(window), caf: window.cancelAnimationFrame.bind(window), now: performance.now.bind(performance) };
const realFrames = (n) => new Promise((done) => { const tick = () => (n-- > 0 ? real.raf(tick) : done()); tick(); });
let now = 0, queue = new Map(), ids = 0, timers = new Map();
Object.assign(real, { timeout: window.setTimeout.bind(window), clear: window.clearTimeout.bind(window) });
const fake = (on) => {
  if (on) {
    now = 1000; queue = new Map(); timers = new Map();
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
let current = null;
const mount = async ({ count = 200, loop = true, rtl = false, zoom = 1, variant = "multi-browse", landing }) => {
  current?.destroy();
  const host = document.getElementById("host");
  host.replaceChildren();
  host.removeAttribute("style");
  for (const name of Object.keys(host.dataset)) delete host.dataset[name];
  const box = document.createElement("div");
  box.style.cssText = "width:${WIDTH}px;height:240px;zoom:" + zoom;
  box.dir = rtl ? "rtl" : "ltr";
  box.style.direction = rtl ? "rtl" : "ltr";
  host.append(box);
  const slides = Array.from({ length: count }, (_, i) => ({ title: "Item " + (i + 1), image: "/img.svg?" + i, alt: "" }));
  window.__decide = window.__paint = undefined;
  if (BUILD === "engine") {
    // The prototype recording (recorded.json) has no 16dp contained strip padding
    // on the 1050px host; pass padding: 0 so both lay out in the same 1050px box.
    const carousel = window.createCarousel({ engine: window.windowedEngine, slides, loop, variant, landing, padding: 0 });
    box.append(carousel.element);
    const target = carousel.element.querySelector(".mtrl-carousel__scroller");
    current = { target, read: () => { const value = window.__core.position; return typeof value === "function" ? value.call(window.__core) : value; }, jump: (at) => window.__core.jump(at), next: () => carousel.next(), destroy: () => carousel.destroy() };
  } else {
    let painted = 0;
    window.__paint = (at) => { painted = at; };
    const proto = window.createProtoCarousel({ recordCount: count, slides, loop, rtl, landing, omega: 20, container: box, onReadout() {} });
    current = { target: box, read: () => painted, unit: proto.lap / count, jump: (at) => proto.engine.jump(at), next: () => proto.next(), destroy: () => proto.destroy() };
  }
  await realFrames(4);
};
window.unit = async () => { await mount({ landing: "A" }); return current.unit; };
window.run = async (stream, landing, unit) => {
  await mount({ ...stream, landing });
  const decisions = [], positions = [], prevented = {};
  const exact = window.__probe;
  const selection = [], rest = [];
  let resize = null;
  const field = document.createElement("input");
  step = capturedAt = -1;
  captured.clear();
  fake(true);
  try {
    current.jump(stream.startPx ?? (stream.start ?? 100) * unit);
    // In a slide that is in the page where the strip is, or nothing would hear of it.
    (current.target.querySelector('.mtrl-carousel__item[data-index="' + Math.round((stream.startPx ?? (stream.start ?? 100) * unit) / unit) + '"]') ?? current.target).append(field);
    if (!field.isConnected) throw new Error("the field is not in the page");
    window.__decide = (value) => decisions.push(value);
    const { left, top } = current.target.getBoundingClientRect();
    if (exact) window.__rest = () => rest.push([performance.now(), exact.selected()]);
    const note = () => {
      positions.push(current.read());
      if (exact) selection.push(exact.selected());
    };
    const event = (step, index) => {
      if (step.type === "resize") {
        const sample = () => [current.target.clientWidth, window.__core.moving(), current.read()];
        const before = sample();
        document.querySelector("#host>div").style.width = step.width + "px";
        exact.resize();
        resize = [before, sample()];
        return;
      }
      if (step.type === "next") { current.next(); return; }
      if (step.type === "click" || step.type === "dragstart" || step.type === "wheel") {
        const init = { bubbles: true, cancelable: true, composed: true, detail: 1, clientX: left + step.x, clientY: top + 100, deltaX: step.dx, deltaY: step.dy };
        const e = step.type === "click" ? new MouseEvent("click", init) : step.type === "wheel" ? new WheelEvent("wheel", init) : new Event("dragstart", init);
        Object.defineProperty(e, "timeStamp", { value: now });
        current.target.dispatchEvent(e);
        prevented[index] = e.defaultPrevented;
        return;
      }
      if (step.type === "blur") { const e = new Event("blur"); Object.defineProperty(e, "timeStamp", { value: now }); window.dispatchEvent(e); return; }
      if (step.type === "hidden") {
        Object.defineProperty(document, "visibilityState", { value: "hidden", configurable: true });
        const e = new Event("visibilitychange");
        Object.defineProperty(e, "timeStamp", { value: now });
        document.dispatchEvent(e);
        delete document.visibilityState;
        return;
      }
      const stamp = now - due(step) + step.t;
      const e = new PointerEvent(step.type, { bubbles: true, cancelable: true, composed: true, pointerId: step.id ?? 7, pointerType: step.pointerType ?? "mouse", isPrimary: step.isPrimary ?? true,
        button: step.type === "pointermove" ? -1 : step.button ?? 0, buttons: step.buttons ?? 0, clientX: left + step.x, clientY: top + (step.y ?? 100) });
      Object.defineProperty(e, "timeStamp", { value: stamp, configurable: true });
      (step.on === "field" ? field : current.target).dispatchEvent(e);
    };
    const due = (step) => step.handled ?? step.t;
    const start = now, steps = [...stream.steps], horizon = due(steps.at(-1)) + 2200;
    let frame = 5;
    while (steps.length || frame < horizon) {
      const t = Math.min(steps.length ? due(steps[0]) : Infinity, frame);
      now = start + t;
      for (const [id, [due, run]] of timers) if (due <= now) { timers.delete(id); run(); }
      if (steps.length && due(steps[0]) <= frame) event(steps.shift(), ++step);
      else {
        const batch = [...queue.values()];
        queue.clear();
        for (const run of batch) run(now);
        frame += 1000 / 60;
      }
      note();
    }
  } finally { fake(false); window.__rest = undefined; }
  if (exact) return { decisions, positions, captured: capturedAt, prevented, resize, selection, rest, moving: window.__core.moving() };
  return { decisions, positions, captured: capturedAt, prevented };
};
window.ready = true;
</script>`;


/** Serves pages, each with its own bundle. */
export const serve = (scripts: Record<string, string>) => Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
  const { pathname } = new URL(request.url);
  const script = /^\/(\w+)\.js$/.exec(pathname);
  if (script) return new Response(scripts[script[1]!], { headers: { "Content-Type": "text/javascript" } });
  if (pathname === "/styles.css") return new Response(css, { headers: { "Content-Type": "text/css" } });
  if (pathname === "/img.svg") return new Response('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"/>', { headers: { "Content-Type": "image/svg+xml" } });
  const page = /^\/(base|copy|engine\w+)\/$/.exec(pathname);
  return page ? new Response(html(page[1]!), { headers: { "Content-Type": "text/html" } }) : new Response(null, { status: 404 });
} });

export interface Recording { width: number; unit: number; runs: Record<string, Run> }
export const key = (build: string, landing: string, stream: Stream) => `${build} ${landing} ${stream.name}`;
const round = (value: number): number => Math.round(value * 1e4) / 1e4;
/** The positions as far as they change: after that they rest. */
const trimmed = ({ decisions, positions, captured, prevented }: Run): Run => {
  const kept = positions.map(round);
  while (kept.length > 1 && kept[kept.length - 1] === kept[kept.length - 2]) kept.pop();
  return {
    decisions: decisions.map((one) => ({ kind: one.landing !== null && Math.abs(one.landing - one.position) < 1e-6 ? "none" : one.kind, hand: round(one.hand), landing: one.landing === null ? one.landing : round(one.landing), position: round(one.position) })),
    positions: kept, captured, prevented,
  };
};
export const open = async (page: Page, port: number, build: string, query = ""): Promise<void> => {
  await page.goto(`http://127.0.0.1:${port}/${build}/${query}`);
  await page.waitForFunction(() => (window as never as { ready?: boolean }).ready);
};
export const run = async (page: Page, stream: Stream, landing: string, unit: number): Promise<Run> =>
  trimmed(await page.evaluate(([stream, landing, unit]) => (window as never as { run: (...args: unknown[]) => Promise<Run> }).run(stream, landing, unit), [JSON.parse(JSON.stringify(stream)), landing, unit] as const));

/** The first way in which two runs differ, or nothing. */
export const differs = (wanted: Run, got: Run, positions: boolean): string => {
  const show = (run: Run) => run.decisions.map((one) => `${one.kind} hand ${one.hand.toFixed(1)} from ${one.position.toFixed(1)} to ${one.landing.toFixed(1)}`).join(", ") || "none";
  const close = (a: number, b: number) => Math.abs(a - b) <= 0.01;
  const same = wanted.decisions.length === got.decisions.length && wanted.decisions.every((one, i) => {
    const other = got.decisions[i]!;
    return one.kind === other.kind && close(one.hand, other.hand) && close(one.landing, other.landing) && close(one.position, other.position);
  });
  if (!same) return `decisions: wanted ${show(wanted)}; got ${show(got)}`;
  if (!positions) return "";
  const at = (run: Run, i: number) => run.positions[Math.min(i, run.positions.length - 1)]!;
  for (let i = 0; i < Math.max(wanted.positions.length, got.positions.length); i++) {
    if (!close(at(wanted, i), at(got, i))) return `position ${i}: wanted ${at(wanted, i)}; got ${at(got, i)}`;
  }
  return "";
};
