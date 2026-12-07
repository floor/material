// test/pages/components/carousel/engine-option/compare.ts
//
// The carousel against the native scrolling it replaced, at rest: the same
// slides, the same boxes and visible bands, the same margins at both edges,
// within a pixel, with the old uncontained end padding removed from the reference;
// the same corners and fades; and names that say the place and
// the total too. Native is recorded in native-geometry.<browser>.json, from the last
// release that scrolled natively. Five layouts, six counts, two widths, both
// directions, the first, second, middle, last but one and last slide; and widths
// between whole pixels, with and without reduced motion.
//   ENGINES=chromium,firefox,webkit bun run test/pages/components/carousel/engine-option/compare.ts
//   VARIANT=multi-browse does one layout.
// RECORD writes native's numbers again, from SOURCE, the src of such a release
// (RECORD=print also prints them, packed, for a run whose files do not stay):
//   mkdir -p tmp/native && git archive v3.17.0-next.8 src | tar -x -C tmp/native
//   RECORD=1 SOURCE=tmp/native/src ENGINES=chromium,firefox,webkit bun run test/pages/components/carousel/engine-option/compare.ts
// The reduced-motion multi-browse preview intentionally differs from native's.
// Record that geometry separately with RECORD_REDUCED_MOTION=1 RECORD=print SOURCE=src.
import { resolve } from "node:path";
import { chromium, firefox, webkit, type Page } from "playwright";
import * as sass from "sass";
import { directionArmsPrelude, sassOptions } from "../../../../../scripts/build-styles";

const root = resolve(import.meta.dir, "../../../../..");
process.chdir(root);
const scratch = resolve(root, "tmp/carousel-engine");
const fixtureOf = (browser: string, reducedMotion = false): string =>
  resolve(import.meta.dir, `${reducedMotion ? "reduced-motion-geometry" : "native-geometry"}.${browser}.json`);
const record = !!process.env.RECORD;
const recordReducedMotion = record && process.env.RECORD_REDUCED_MOTION === "1";
if (record && !process.env.SOURCE) throw new Error("RECORD needs SOURCE for the geometry being recorded");
// #1122 corrects the oversized focal preview at this sampled width.
const reducedMotionReference = (key: string): boolean => key.startsWith("multi-browse 560.25 ") && key.includes(" reduce ");
const source = resolve(process.env.SOURCE ?? "src");
await Bun.write(resolve(scratch, "compare-entry.ts"), `
  import { createCarousel } from "${source}/components/carousel/index";
  Object.assign(window, { createCarousel });`);
const output = await Bun.build({ entrypoints: [resolve(scratch, "compare-entry.ts")], target: "browser", format: "esm" });
if (!output.success) throw new Error(String(output.logs));
const script = await output.outputs[0]!.text();
const css = sass.compileString(directionArmsPrelude() + (await Bun.file(resolve(source, "styles/main.scss")).text()),
  { ...sassOptions(), loadPaths: [resolve(source, "styles")] }).css;

const html = `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/styles.css"><body style="margin:0;padding:20px">
<script type="module">
await import("/carousel.js");
const frames = (n) => new Promise((done) => { const tick = () => n-- > 0 ? requestAnimationFrame(tick) : done(); tick(); });
const shown = [];
const boxes = (carousel) => {
  const strip = carousel.element.querySelector(".mtrl-carousel__scroller").getBoundingClientRect();
  const vertical = carousel.element.classList.contains("mtrl-carousel--vertical");
  const out = {};
  for (const item of carousel.element.querySelectorAll(".mtrl-carousel__item")) {
    if (getComputedStyle(item).visibility === "hidden") continue;
    const box = item.getBoundingClientRect();
    const inset = /^inset\\(([^)]*?)( round|\\))/.exec(item.style.clipPath)?.[1].trim().split(/\\s+/).map(parseFloat) ?? [0, 0];
    const cut = vertical ? inset[0] : inset[1] ?? 0;
    const at = vertical ? box.top - strip.top : box.left - strip.left;
    const length = vertical ? box.height : box.width;
    const limit = vertical ? strip.height : strip.width;
    const from = at + cut, to = at + length - cut;
    // What shows in the strip by half a pixel or more.
    if (Math.min(to, limit) - Math.max(from, 0) < 0.5) continue;
    out[item.dataset.index] = { at, length, from, to, height: vertical ? box.width : box.height,
      // Cut by the clip, or whole and rounded by its own box: what is painted is the corner.
      corner: (/round (.+)\\)$/.exec(getComputedStyle(item).clipPath)?.[1] ?? getComputedStyle(item).borderRadius) + " " + getComputedStyle(item).overflow,
      fade: parseFloat(getComputedStyle(item).getPropertyValue("--mtrl-carousel-fade") || "1"), label: item.getAttribute("aria-label") };
  }
  return out;
};
window.mount = async ({ variant, width, rtl, counts, itemWidth }) => {
  for (const { carousel } of shown.splice(0)) carousel.destroy();
  document.querySelectorAll(".host").forEach((host) => host.remove());
  for (const count of counts) {
    const host = document.createElement("div");
    host.className = "host";
    host.dir = rtl ? "rtl" : "ltr";
    host.style.cssText = "width:" + width + "px;height:200px;margin-bottom:8px";
    document.body.append(host);
    const slides = Array.from({ length: count }, (_, i) => ({ title: i % 2 ? "Slide " + (i + 1) : "", description: "About " + (i + 1) }));
    const carousel = window.createCarousel({ variant, slides, itemWidth });
    host.append(carousel.element);
    const strip = carousel.element.querySelector(".mtrl-carousel__scroller");
    const scrollTo = strip.scrollTo;
    strip.scrollTo = function (options) { scrollTo.call(this, { ...options, behavior: "instant" }); };
    shown.push({ count, carousel });
  }
  await frames(4);
};
/** Each carousel at a slide, at rest: what it shows, and where native has scrolled to and the stop it was sent to. */
window.measure = async (which) => {
  const indexOf = (count) => Math.max(0, Math.min(count - 1, which === "mid" ? count >> 1 : which < 0 ? count + which : which));
  for (const { count, carousel } of shown) carousel.goTo(indexOf(count));
  // At rest: nothing has moved for ten frames.
  for (let last = "", still = 0; still < 10;) {
    await frames(1);
    const now = JSON.stringify(shown.map(({ carousel }) => boxes(carousel)));
    still = now === last ? still + 1 : 0;
    last = now;
  }
  return shown.map(({ count, carousel }) => {
    const strip = carousel.element.querySelector(".mtrl-carousel__scroller");
    const vertical = carousel.element.classList.contains("mtrl-carousel--vertical");
    const snap = carousel.element.querySelectorAll(".mtrl-carousel__snap")[indexOf(count)];
    return { count, boxes: boxes(carousel), value: carousel.getValue(), limit: vertical ? carousel.element.clientHeight : carousel.element.clientWidth,
      scrolled: vertical ? strip.scrollTop : strip.scrollLeft, stop: snap ? parseFloat(snap.style.right || snap.style.left || snap.style.top) : null,
      mounted: carousel.slides.getElements().length };
  });
};
window.ready = true;
</script>`;
const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
  const { pathname } = new URL(request.url);
  if (pathname === "/carousel.js") return new Response(script, { headers: { "Content-Type": "text/javascript" } });
  if (pathname === "/styles.css") return new Response(css, { headers: { "Content-Type": "text/css" } });
  return new Response(html, { headers: { "Content-Type": "text/html" } });
} });

interface Box { at: number; length: number; from: number; to: number; height: number; corner: string; fade: number; label: string | null }
interface Measured { count: number; boxes: Record<string, Box>; value: number; limit: number; scrolled: number; stop: number | null; mounted: number }
/** One slide as recorded: index, start, length, clip, height, corner (an index into the file's list), fade */
type Packed = [number, number, number, number, number, number, number];
/** One case as recorded: value, size of the strip, where native had scrolled to, the stop it was sent to, its slides */
type Case = [number, number, number, number | null, Packed[]];
interface Fixture { recorded: { from: string; commit: string; command: string; at: string; browser: string }; corners: string[]; cases: Record<string, Case> }
/** What the file keeps of a number: a ten-thousandth of a pixel. */
const PRECISION = 10_000;
const kept = (value: number): number => Math.round(value * PRECISION) / PRECISION;
const pack = (row: Measured, corners: string[]): Case => [row.value, kept(row.limit), kept(row.scrolled), row.stop === null ? null : kept(row.stop),
  Object.entries(row.boxes).map(([index, box]): Packed => {
    const corner = corners.indexOf(box.corner) + 1 || corners.push(box.corner);
    return [Number(index), kept(box.at), kept(box.length), kept(box.from - box.at), kept(box.height), corner - 1, kept(box.fade)];
  })];
/** A case as native had it, with the names it gave: a slide's title, or its place when it had none. */
const unpack = ([value, limit, scrolled, stop, slides]: Case, count: number, corners: string[]): Omit<Measured, "mounted"> => ({
  count, value, limit, scrolled, stop,
  boxes: Object.fromEntries(slides.map(([index, at, length, cut, height, corner, fade]) => [String(index), {
    at, length, from: at + cut, to: at + length - cut, height, corner: corners[corner]!, fade,
    label: index % 2 ? `Slide ${index + 1}` : `${index + 1} of ${count}`,
  }])),
});
/** Remove the old uncontained end padding from the recorded geometry. */
const withoutUncontainedEndPadding = (native: Omit<Measured, "mounted">, rtl: boolean): Omit<Measured, "mounted"> => {
  const last = native.boxes[native.count - 1];
  if (!last) return native;
  const trailing = rtl ? last.from : native.limit - last.to;
  // A short strip can have empty space at the end even at scroll position zero.
  const shift = Math.min(Math.max(0, trailing), Math.abs(native.scrolled)) * (rtl ? -1 : 1);
  if (!shift) return native;
  const boxes = Object.fromEntries(Object.entries(native.boxes).map(([index, box]) => [index, {
    ...box, at: box.at + shift, from: box.from + shift, to: box.to + shift,
  }]));
  return { ...native, boxes };
};

/** One browser's file, one case to a line. */
const write = (fixture: Fixture): string => `{"recorded":${JSON.stringify(fixture.recorded)},\n"corners":${JSON.stringify(fixture.corners)},\n"cases":{\n${
  Object.entries(fixture.cases).map(([key, value]) => `${JSON.stringify(key)}:${JSON.stringify(value)}`).join(",\n")
}\n}}\n`;
const LIMIT = 1;
/** A difference at the file's precision: the same every run. */
const over = (a: number, b: number, limit: number): boolean => Math.round(Math.abs(a - b) * PRECISION) > limit * PRECISION;

/** How the engine differs from the reference at one case, and its largest difference in pixels. */
const differences = (reference: Omit<Measured, "mounted">, engine: Measured, source: string): { faults: string[]; worst: number } => {
  const a = reference.boxes, b = engine.boxes, faults: string[] = [];
  let worst = 0;
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (!a[key] || !b[key]) { faults.push(`${a[key] ? "engine" : source} lacks slide ${key} ${JSON.stringify(a[key] ?? b[key])}`); continue; }
    for (const field of ["at", "length", "from", "to", "height"] as const) {
      const off = Math.abs(a[key][field] - b[key][field]);
      worst = Math.max(worst, off);
      if (over(a[key][field], b[key][field], LIMIT)) faults.push(`${key}.${field} ${source} ${a[key][field].toFixed(2)} engine ${b[key][field].toFixed(2)}`);
    }
    if (a[key].corner !== b[key].corner) faults.push(`${key}.corner ${source} ${a[key].corner} engine ${b[key].corner}`);
    if (over(a[key].fade, b[key].fade, 0.02)) faults.push(`${key}.fade ${source} ${a[key].fade} engine ${b[key].fade}`);
    // The engine's names say the place and the total too: most of its slides are not in the page to be counted.
    const ordinal = `${Number(key) + 1} of ${engine.count}`;
    if (b[key].label !== (a[key].label === ordinal ? ordinal : `${a[key].label}, ${ordinal}`)) faults.push(`${key}.label ${a[key].label} ${b[key].label}`);
  }
  const margins = (shown: Record<string, Box>, limit: number) => [Math.min(...Object.values(shown).map(({ from }) => from)), limit - Math.max(...Object.values(shown).map(({ to }) => to))];
  const [theirs, ours] = [margins(a, reference.limit), margins(b, engine.limit)];
  for (const side of [0, 1]) if (over(ours[side]!, theirs[side]!, LIMIT)) faults.push(`margin ${side} ${source} ${theirs[side]!.toFixed(2)} engine ${ours[side]!.toFixed(2)}`);
  if (reference.value !== engine.value) faults.push(`value ${source} ${reference.value} engine ${engine.value}`);
  return { faults, worst };
};

// The rows that differ, each by its name and for its own cause: native rests off
// its stop. A row is let through only while native was at this number for this
// stop and differs in exactly these ways, the engine's numbers with them. A
// difference that comes within the limit at the file's precision is named in
// `within`: the row stays, as evidence of where native rested.
interface Known { scrolled: number; stop: number; faults: string[]; cause: string; within?: string[] }
const KNOWN: Record<string, Known> = {
  "webkit multi-browse 719.5 rtl no-preference count 8 slide 0": {
    scrolled: -1, stop: 0,
    faults: [
      "0.at native 445.77 engine 444.42", "0.from native 448.73 engine 447.08", "0.to native 704.55 engine 703.50",
      "1.at native 181.47 engine 179.99", "1.from native 183.97 engine 182.66", "1.to native 440.72 engine 439.07",
      "2.to native 175.96 engine 174.65", "margin 1 native 15.45 engine 16.50",
    ],
    cause: "WebKit rests native at -1, RTL in a width between whole pixels",
  },
  "webkit multi-browse 905.75 rtl no-preference count 3 slide 0": {
    scrolled: -1, stop: 0,
    faults: [
      "0.at native 610.09 engine 595.76", "0.from native 745.43 engine 598.43", "0.to native 771.41 engine 889.75", "0.fade native 0.073 engine 0.982",
      "1.at native 305.43 engine 296.43", "1.from native 305.43 engine 299.09", "1.to native 602.08 engine 590.42",
      "2.at native 0.76 engine -2.91", "2.from native 0.76 engine -0.24", "2.to native 297.42 engine 291.08",
      "margin 0 native 0.76 engine -0.24", "margin 1 native 134.59 engine 16.25",
    ],
    cause: "WebKit rests native at -1, RTL in a width between whole pixels, and with three slides that shrinks the first one",
    within: ["2.from native 0.76 engine -0.24", "margin 0 native 0.76 engine -0.24"],
  },
};
for (const [variant, motion, stops] of [
  ["hero", "no-preference", [992, 3592, 20232]], ["hero", "reduce", [1136, 3976, 22152]], ["hero-center", "reduce", [1136, 3976, 22152]],
] as const) [3, 8, 40].forEach((count, i) => {
  const stop = stops[i]!;
  KNOWN[`chromium ${variant} 560.25 rtl ${motion} count ${count} slide -1`] = {
    scrolled: 1 - stop, stop,
    faults: motion === "reduce" ? [`${count - 1}.from native 15.24 engine 16.25`, "margin 0 native 15.24 engine 16.25"] : [`${count - 1}.to native 511.25 engine 512.25`],
    cause: "Chromium rests native a pixel short of its last stop, RTL in a width between whole pixels",
    ...(motion === "reduce" ? {} : { within: [`${count - 1}.to native 511.25 engine 512.25`] }),
  };
});
const seen = new Set<string>();
/** Reports a row, and returns whether it is a fault. */
const report = (label: string, native: Omit<Measured, "mounted">, faults: string[]): boolean => {
  const known = KNOWN[label];
  if (!known) {
    if (faults.length) console.log(`FAIL ${label}: ${faults.slice(0, 4).join("; ")}`);
    return faults.length > 0;
  }
  seen.add(label);
  const expected = known.faults.filter((fault) => !known.within?.includes(fault));
  if (native.scrolled === known.scrolled && native.stop !== null && Math.abs(native.stop - known.stop) < 0.01 && JSON.stringify(faults) === JSON.stringify(expected)) {
    const within = known.within ? ` Within the limit at the file's 0.0001 px: ${known.within.join("; ")}.` : "";
    console.log(`KNOWN ${label}: native at ${native.scrolled} for a stop at ${native.stop}. ${known.cause}.${within}`);
    return false;
  }
  console.log(`FAIL ${label}: the known difference has changed. Native was at ${native.scrolled} for ${native.stop}, and the engine differs in ${JSON.stringify(faults)}. Known: ${JSON.stringify(known)}`);
  return true;
};

const selectedVariant = recordReducedMotion ? "multi-browse" : process.env.VARIANT;
const variants = ["multi-browse", "uncontained", "hero", "hero-center", "full-screen"].filter((variant) => !selectedVariant || selectedVariant === variant);
let faulty = 0;
const written: Fixture[] = [];
try {
  for (const name of (process.env.ENGINES ?? "chromium").split(",")) {
    const fixture: Fixture = record
      ? { recorded: { from: process.env.RECORD_FROM ?? "", commit: process.env.RECORD_COMMIT ?? "", command: process.env.RECORD_COMMAND ?? "", at: new Date().toISOString(), browser: name }, corners: [], cases: {} }
      : await Bun.file(fixtureOf(name)).json();
    if (record) written.push(fixture);
    const reducedFixture: Fixture | undefined = !record && variants.includes("multi-browse")
      ? await Bun.file(fixtureOf(name, true)).json()
      : undefined;
    const browser = await ({ chromium, firefox, webkit } as Record<string, typeof chromium>)[name]!.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
      page.on("pageerror", (error) => { faulty++; console.log(name, "page error", error.message); });
      await page.goto(`http://127.0.0.1:${server.port}/`);
      await page.waitForFunction(() => (window as never as { ready?: boolean }).ready);
      let cases = 0, worst = 0, mounted = 0;
      const run = async (label: (count: number) => string, which: number | string) => {
        const rows = await page.evaluate((which) => (window as never as { measure: (w: unknown) => Promise<unknown> }).measure(which), which) as Measured[];
        for (const row of rows) {
          const key = label(row.count);
          cases++;
          if (record) {
            if (!recordReducedMotion || reducedMotionReference(key)) fixture.cases[key] = pack(row, fixture.corners);
            continue;
          }
          const usesReducedReference = reducedMotionReference(key);
          const baseline = usesReducedReference ? reducedFixture! : fixture;
          const expected = baseline.cases[key];
          if (!expected) { faulty++; console.log(`FAIL ${name} ${key}: not recorded`); continue; }
          const native = unpack(expected, row.count, baseline.corners);
          const reference = key.startsWith("uncontained ") ? withoutUncontainedEndPadding(native, key.includes(" rtl ")) : native;
          const { faults, worst: off } = differences(reference, row, usesReducedReference ? "reference" : "native");
          worst = Math.max(worst, off);
          mounted = Math.max(mounted, row.mounted);
          if (!Object.keys(row.boxes).length) faults.push("nothing shows");
          if (report(`${name} ${key}`, native, faults)) faulty++;
        }
      };
      if (!recordReducedMotion) for (const variant of variants) for (const width of [360, 900]) for (const rtl of [false, true]) {
        const options = { variant, width, rtl, counts: [1, 3, 5, 8, 40, 200] };
        await page.evaluate((options) => (window as never as { mount: (o: unknown) => Promise<void> }).mount(options), options);
        for (const which of [0, 1, "mid", -2, -1]) await run((count) => `${variant} ${width} ${rtl ? "rtl" : "ltr"} count ${count} slide ${which}`, which);
      }
      // Widths between whole pixels, and reduced motion, whose keylines can leave slivers inside the strip.
      for (const reducedMotion of ["no-preference", "reduce"] as const) {
        if (recordReducedMotion && reducedMotion !== "reduce") continue;
        await page.emulateMedia({ reducedMotion });
        for (const variant of variants) for (const width of [560.25, 719.5, 905.75]) for (const rtl of [false, true]) {
          const options = { variant, width, rtl, counts: [3, 8, 40] };
          await page.evaluate((options) => (window as never as { mount: (o: unknown) => Promise<void> }).mount(options), options);
          for (const which of [0, -1]) await run((count) => `${variant} ${width} ${rtl ? "rtl" : "ltr"} ${reducedMotion} count ${count} slide ${which}`, which);
        }
      }
      await page.emulateMedia({ reducedMotion: "no-preference" });
      if (!record) for (const label of Object.keys(KNOWN)) {
        const [engine, variant] = label.split(" ");
        if (engine === name && variants.includes(variant!) && !seen.has(label)) { faulty++; console.log(`FAIL ${label}: the known row was not run`); }
      }
      console.log(record ? `${name}: ${cases} cases recorded` : `${name}: ${cases} cases, worst difference ${worst.toFixed(3)} px, at most ${mounted} slides mounted`);
    } finally { await browser.close(); }
  }
} finally { server.stop(true); }
for (const fixture of written) {
  const file = fixtureOf(fixture.recorded.browser, recordReducedMotion);
  const text = write(fixture);
  await Bun.write(file, text);
  console.log(`recorded ${file}, ${text.length} bytes`);
  // RECORD=print also writes it out, gzipped and in base64 lines, for a machine whose files go away with the run.
  if (process.env.RECORD === "print") {
    const packed = Buffer.from(Bun.gzipSync(Buffer.from(text))).toString("base64");
    console.log(`=== FIXTURE ${fixture.recorded.browser} BEGIN`);
    for (let at = 0; at < packed.length; at += 4000) console.log(packed.slice(at, at + 4000));
    console.log(`=== FIXTURE ${fixture.recorded.browser} END`);
  }
}
console.log(faulty ? `${faulty} faults` : "no faults");
process.exit(faulty ? 1 : 0);
