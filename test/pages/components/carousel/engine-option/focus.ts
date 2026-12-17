// test/pages/components/carousel/engine-option/focus.ts
//
// Where the focus is when a press has stopped a moving strip and it rests, and
// that nothing moves the focus of someone who did not stop it. The grid of the
// independent check: a page of 390 x 780, a strip of 390 x 300, 40 slides from
// index 6, three layouts, snap on and off, caught below and above half, the near
// or the far slide pressed, and at rest; touch and mouse. The page holds the
// frame clock, so the strip does not move while a press is delivered.
//   ENGINES=chromium,firefox,webkit bun run test/pages/components/carousel/engine-option/focus.ts
// MUTATE puts a fault in, and the cases on it must then fail:
//   stays       a catch leaves the focus where the strip has left it
//   everyrest   every rest hands the focus on, a timer's and the wheel's too
// SOURCE is another commit's src, to see what it did. position, moving and
// pressed are a getter there and a method here; the page reads either.
import assert from "node:assert/strict";
import { chromium, firefox, webkit, type Page } from "playwright";
import { bundle, css } from "../engine-parity/builds";

const wiring = /carousel\/engine\/windowed\.ts$/;
type Edit = [RegExp, string, string];
const probe: Edit[] = [[wiring, "  const announce = createAnnouncer(element);", "  (window as any).__stops = () => layout?.stops;\n  const announce = createAnnouncer(element);"]];
const faults: Record<string, Edit> = {
  stays: [wiring, "    if (caught) {\n", "    if (caught && !caught) {\n"],
  everyrest: [wiring, "    if (caught) {\n", "    if (true as boolean) {\n"],
};
const fault = process.env.MUTATE ? faults[process.env.MUTATE] : null;
if (process.env.MUTATE && !fault) throw new Error(`no fault ${process.env.MUTATE}`);
const script = await bundle([...probe, ...(fault ? [fault] : [])] as never);

const page = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/styles.css">
<style>body{margin:0;min-height:1100px}header{height:96px}main{width:390px;height:300px;overflow:hidden}main>.mtrl-carousel{width:100%;height:100%}</style>
<header><button id="before">Before</button></header><main></main>
<script type="module">
const q = new URLSearchParams(location.search), variant = q.get("variant"), vertical = variant === "full-screen";
await import("/engine.js");
const slides = Array.from({ length: 40 }, (_, i) => {
  const content = document.createElement("div");
  content.innerHTML = '<input aria-label="Field ' + (i + 1) + '" value="x" style="width:60px">';
  return { title: "Slide " + (i + 1), alt: "", image: "/img.svg", content };
});
const carousel = window.createCarousel({ engine: window.windowedEngine, variant, initialSlide: 6, snap: q.get("snap") === "true", loop: false, slides });
document.querySelector("main").append(carousel.element);
const strip = carousel.element.querySelector(".mtrl-carousel__scroller");
const region = carousel.element.querySelector("[aria-live]");
const capture = strip.setPointerCapture;
strip.setPointerCapture = function (id) { try { capture.call(this, id); } catch {} };
const core = window.__core, stops = () => window.__stops();
const read = (name) => { const value = core[name]; return typeof value === "function" ? value.call(core) : value; };
const indexOf = (node) => { const item = node?.closest?.(".mtrl-carousel__item"); return item ? Number(item.dataset.index) : null; };
// The painted span along the axis inside the strip, after the clip.
const span = (item) => {
  if (!item) return null;
  if (item.style.visibility === "hidden") return 0;
  const r = item.getBoundingClientRect(), v = strip.getBoundingClientRect();
  const raw = /^inset\\(([^)]+)\\)/.exec(item.style.clipPath)?.[1]?.split(/\\s+round\\s+/)[0]?.trim().split(/\\s+/) ?? [];
  const sides = raw.map((value) => (value.endsWith("%") ? 0 : parseFloat(value) || 0));
  const startInset = vertical ? sides[0] ?? 0 : sides.length >= 4 ? sides[3] : sides.length === 1 ? sides[0] : 0;
  const endInset = vertical ? sides.length >= 3 ? sides[2] : sides[0] ?? 0 : sides.length === 1 ? sides[0] : sides[1] ?? 0;
  const [from, to, lo, hi] = vertical ? [r.top, r.bottom, v.top, v.bottom] : [r.left, r.right, v.left, v.right];
  return Math.round(Math.max(0, Math.min(to - endInset, hi) - Math.max(from + startInset, lo)));
};
const focus = () => {
  const el = document.activeElement, item = el?.closest?.(".mtrl-carousel__item");
  return { at: item ? Number(item.dataset.index) : (el?.id || el?.tagName || null), inside: !!item && el !== item, span: span(item) };
};
let phase = "setup", log = [], queue = new Map(), seq = 0, now = 0, origin = 0, fake = true;
const note = (kind, data) => log.push({ phase, kind, ...data });
carousel.on("change", ({ value }) => note("change", { value }));
new MutationObserver(() => { if (region.textContent) note("live", { text: region.textContent }); }).observe(region, { childList: true, characterData: true, subtree: true });
addEventListener("focusin", (e) => note("focus", { at: indexOf(e.target) ?? (e.target.id || e.target.tagName), label: e.target.getAttribute?.("aria-label") }), true);
addEventListener("pointerdown", (e) => { if (e.isTrusted) note("down", { type: e.pointerType, prevented: false, index: indexOf(e.target) }); }, true);
addEventListener("mousedown", (e) => { if (e.isTrusted) note("mousedown", {}); }, true);
const flush = async () => { await Promise.resolve(); await Promise.resolve(); };
const frame = async () => {
  if (!fake) { await new Promise((done) => requestAnimationFrame(done)); await flush(); return; }
  now += 1000 / 60;
  const run = [...queue.values()];
  queue.clear();
  for (const f of run) f(now);
  await flush();
};
const state = () => {
  const position = read("position");
  const nearest = stops().nearest(position);
  return { position, moving: read("moving"), pressed: read("pressed"), value: carousel.getValue(), nearest: stops().indexAt(nearest, carousel.getValue()), focus: focus(), live: region.textContent };
};
const hits = () => {
  const r = strip.getBoundingClientRect(), found = new Map();
  for (let d = 8; d < (vertical ? r.height : r.width) - 6; d += 4) {
    const x = vertical ? r.left + r.width * 0.5 : r.left + d, y = vertical ? r.top + d : r.top + r.height * 0.5;
    const target = document.elementFromPoint(x, y), index = indexOf(target);
    if (index === null || target.closest("input")) continue;
    (found.get(index) ?? found.set(index, []).get(index)).push({ x, y });
  }
  return [...found].map(([index, points]) => ({ index, ...points[Math.floor(points.length / 2)], span: points.length * 4 }));
};
window.t = {
  vertical,
  start(clock) {
    fake = clock;
    document.querySelector("#before").focus();
    log = [];
    origin = read("position");
    if (fake) {
      now = performance.now();
      Object.defineProperty(performance, "now", { configurable: true, value: () => now });
      window.requestAnimationFrame = (f) => { queue.set(++seq, f); return seq; };
      window.cancelAnimationFrame = (h) => queue.delete(h);
    }
    return { origin, pitch: stops().of(7, origin) - origin, state: state() };
  },
  phase(name) { phase = name; },
  state,
  // A press that is not trusted: it gives no focus.
  throw(pointerType) {
    const r = strip.getBoundingClientRect(), x = r.left + r.width * 0.66, y = r.top + r.height * 0.66, t = performance.now();
    const fire = (type, i, buttons) => {
      const e = new PointerEvent(type, { bubbles: true, cancelable: true, composed: true, pointerId: 41, pointerType, isPrimary: true, button: type === "pointermove" ? -1 : 0, buttons,
        clientX: vertical ? x : x - i * 8, clientY: vertical ? y - i * 8 : y });
      Object.defineProperty(e, "timeStamp", { value: t + i * 5 });
      strip.dispatchEvent(e);
    };
    fire("pointerdown", 0, 1);
    for (let i = 1; i <= 5; i++) fire("pointermove", i, 1);
    fire("pointerup", 5, 0);
    return state();
  },
  async reach(fraction) {
    const pitch = stops().of(7, origin) - origin;
    for (let i = 0; i < 240 && read("moving") && read("position") < origin + pitch * fraction; i++) await frame();
    return { ...state(), fraction: (read("position") - origin) / pitch };
  },
  async rest() {
    for (let i = 0, still = 0; i < 600 && still < 8; i++) { await frame(); still = read("moving") || (fake && queue.size) ? 0 : still + 1; }
    await flush();
    return state();
  },
  pick(which) {
    const shown = hits(), s = state();
    const near = shown.find((p) => p.index === s.nearest);
    const far = shown.filter((p) => p.index !== s.nearest).sort((a, b) => Math.abs(b.index - s.nearest) - Math.abs(a.index - s.nearest))[0];
    const other = shown.filter((p) => p.index !== s.value).sort((a, b) => a.index - b.index)[0];
    return (which === "near" ? near : which === "far" ? far : other ?? shown.find((p) => p.index === s.value)) ?? null;
  },
  goTo(i) { carousel.goTo(i); },
  field(i) { carousel.slides.getElements().find((el) => Number(el.dataset.index) === i)?.querySelector("input")?.focus(); return focus(); },
  wheel(delta, times) { for (let i = 0; i < times; i++) strip.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, deltaX: vertical ? 0 : delta, deltaY: vertical ? delta : 0 })); },
  log() { return log; },
};
window.ready = true;
</script>`;
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
  const { pathname } = new URL(request.url);
  if (pathname === "/engine.js") return new Response(script, { headers: { "Content-Type": "text/javascript" } });
  if (pathname === "/styles.css") return new Response(css, { headers: { "Content-Type": "text/css" } });
  if (pathname === "/img.svg") return new Response('<svg xmlns="http://www.w3.org/2000/svg" width="64" height="48"><rect width="64" height="48" fill="#875a83"/></svg>', { headers: { "Content-Type": "image/svg+xml" } });
  return new Response(page, { headers: { "Content-Type": "text/html" } });
} });
const address = `http://127.0.0.1:${server.port}/`;

interface Focus { at: number | string | null; inside: boolean; span: number | null }
interface State { position: number; moving: boolean; value: number; nearest: number; focus: Focus; live: string }
interface Entry { phase: string; kind: string; value?: number; text?: string; at?: number | string; label?: string; type?: string; index?: number }
const call = <T>(page: Page, name: string, ...args: unknown[]): Promise<T> =>
  page.evaluate(([name, args]) => (window as never as { t: Record<string, (...a: unknown[]) => unknown> }).t[name as string]!(...(args as unknown[])), [name, args] as const) as Promise<T>;
const open = async (page: Page, variant: string, snap: boolean) => {
  await page.goto(`${address}?${new URLSearchParams({ variant, snap: String(snap) })}`);
  await page.waitForFunction(() => (window as never as { ready?: boolean }).ready);
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
};
const press = async (page: Page, device: string, { x, y }: { x: number; y: number }) => {
  if (device === "touch") return page.touchscreen.tap(x, y);
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.up();
};
const layouts = ["multi-browse", "hero", "full-screen"];
let failures = 0;
const check = (name: string, ok: boolean, said: string) => {
  if (ok) return;
  failures++;
  console.log(`FAIL ${name}: ${said}`);
};
for (const engine of (process.env.ENGINES ?? "chromium").split(",")) {
  const browser = await ({ chromium, firefox, webkit } as Record<string, typeof chromium>)[engine]!.launch();
  try {
    let hidden = 0, cases = 0;
    for (const device of ["touch", "mouse"]) {
      const context = await browser.newContext({ viewport: { width: 390, height: 780 }, hasTouch: device === "touch" });
      const page = await context.newPage();
      page.on("pageerror", (error) => { failures++; console.log(`page error ${engine}: ${error.message}`); });
      try {
        for (const variant of layouts) for (const snap of [true, false]) for (const offset of ["below", "above", "at rest"]) for (const target of offset === "at rest" ? ["rest"] : ["near", "far"]) {
          const name = `${engine} ${device} ${variant} snap ${snap ? "on" : "off"} ${offset} ${target}`;
          cases++;
          try {
            await open(page, variant, snap);
            await call(page, "start", true);
            if (offset !== "at rest") {
              await call(page, "phase", "throw");
              const thrown = await call<State>(page, "throw", device);
              assert.ok(thrown.moving, "the throw did not move it");
              const at = await call<State & { fraction: number }>(page, "reach", offset === "below" ? 0.35 : 0.64);
              assert.ok(at.moving && (offset === "below" ? at.fraction < 0.5 : at.fraction > 0.5 && at.fraction < 1), `caught at ${at.fraction.toFixed(2)}`);
            }
            const aim = await call<{ x: number; y: number; index: number } | null>(page, "pick", target);
            assert.ok(aim, "nothing to press");
            await call(page, "phase", "tap");
            await press(page, device, aim);
            await call(page, "phase", "settle");
            const rest = await call<State>(page, "rest");
            const follow = await call<{ x: number; y: number; index: number } | null>(page, "pick", "rest");
            await call(page, "phase", "next");
            if (follow) await press(page, device, follow);
            const final = await call<State>(page, "rest");
            const log = await call<Entry[]>(page, "log");
            const of = (phase: string, kind: string) => log.filter((e) => e.phase === phase && e.kind === kind);
            const live = [...of("tap", "live"), ...of("settle", "live")].map((e) => e.text);
            const moved = of("settle", "focus").length > 0;
            const said = JSON.stringify({ tapped: aim.index, rest: rest.value, focus: rest.focus, live, moved, next: follow?.index, final: [final.value, final.focus.at] });
            const seen = typeof rest.focus.at === "number" && rest.focus.span! >= 1;
            if (typeof rest.focus.at === "number" && !seen) hidden++;
            check(name, seen, `the focus is on a slide out of view: ${said}`);
            // On the pressed slide while it is in view, otherwise on the one it rests on, which the focus tells alone.
            check(name, rest.focus.at === (moved ? rest.value : aim.index), `the focus is not where it belongs: ${said}`);
            check(name, moved ? live.length === 0 : live.length <= 1, `told more than once: ${said}`);
            if (follow) check(name, final.value === follow.index && final.focus.at === follow.index, `the next press does not select: ${said}`);
          } catch (error) {
            failures++;
            console.log(`FAIL ${name}: ${(error as Error).message.split("\n")[0]}`);
          }
        }
      } finally { await context.close(); }
    }
    console.log(`${engine}: ${cases} cases, ${hidden} with the focus on a slide out of view`);

    // Nobody stops the strip: the focus stays where it was, in view or not.
    const context = await browser.newContext({ viewport: { width: 390, height: 780 } });
    const page = await context.newPage();
    page.on("pageerror", (error) => { failures++; console.log(`page error ${engine}: ${error.message}`); });
    try {
      for (const variant of ["multi-browse", "full-screen"]) for (const scene of ["keys, then a timer", "a field, then a timer", "keys, then the wheel", "the arrow keys", "a mouse drag over a slide"]) {
        const name = `${engine} ${variant}: ${scene}`;
        try {
          await open(page, variant, true);
          await call(page, "start", false);
          const forward = variant === "full-screen" ? "ArrowDown" : "ArrowRight";
          if (scene.startsWith("keys") || scene === "the arrow keys") {
            await page.keyboard.press("Tab");
            await page.keyboard.press(forward);
            await call(page, "rest");
          }
          if (scene.startsWith("a field")) await call(page, "field", 6);
          const before = await call<State>(page, "state");
          await call(page, "phase", "move");
          if (scene.endsWith("a timer")) await call(page, "goTo", before.value + 5);
          if (scene.endsWith("the wheel")) { await call(page, "wheel", 120, 6); await page.waitForTimeout(400); }
          if (scene === "the arrow keys") for (let i = 0; i < 3; i++) await page.keyboard.press(forward);
          if (scene === "a mouse drag over a slide") {
            const aim = (await call<{ x: number; y: number } | null>(page, "pick", "near"))!;
            await page.mouse.move(aim.x, aim.y);
            await page.mouse.down();
            for (let i = 1; i <= 8; i++) await page.mouse.move(variant === "full-screen" ? aim.x : aim.x - i * 30, variant === "full-screen" ? aim.y - i * 30 : aim.y);
            await page.mouse.up();
          }
          const after = await call<State>(page, "rest");
          await page.waitForTimeout(150);
          const log = await call<Entry[]>(page, "log");
          const moves = log.filter((e) => e.phase === "move" && e.kind === "focus").map((e) => e.at);
          const said = `${JSON.stringify(before.focus)} -> ${JSON.stringify(after.focus)}, rests on ${after.value}, focus moves ${JSON.stringify(moves)}`;
          console.log(`${name}: ${said}`);
          assert.ok(after.value !== before.value, "nothing moved");
          if (scene === "the arrow keys") check(name, after.focus.at === after.value && after.focus.span! >= 1, `the keys' focus is not on the slide: ${said}`);
          else if (scene === "a mouse drag over a slide") check(name, moves.length === 1, `a focus other than the press's: ${said}`);
          else check(name, moves.length === 0 && after.focus.at === before.focus.at && after.focus.inside === before.focus.inside, `the focus moved: ${said}`);
        } catch (error) {
          failures++;
          console.log(`FAIL ${name}: ${(error as Error).message.split("\n")[0]}`);
        }
      }
    } finally { await context.close(); }
  } finally { await browser.close(); }
}
server.stop(true);
console.log(failures ? `${failures} failures` : "no failures");
process.exit(failures ? 1 : 0);
