// test/pages/components/carousel/engine-option/compare.ts
//
// The windowed engine against native scrolling, at rest: the same slides, the
// same boxes and visible bands, the same margins at both edges, within a pixel;
// the same corners; and the same pixels, each of which must have its like
// within a pixel in the other. Five layouts, six counts, two widths, both
// directions, the first, second, middle, last but one and last slide.
//   ENGINES=chromium,firefox,webkit bun run test/pages/components/carousel/engine-option/compare.ts
//   VARIANT=multi-browse does one layout.
import { resolve } from "node:path";
import { chromium, firefox, webkit, type Page } from "playwright";
import * as sass from "sass";
import { directionArmsPrelude, sassOptions } from "../../../../../scripts/build-styles";

const root = resolve(import.meta.dir, "../../../../..");
process.chdir(root);
const scratch = resolve(root, "tmp/carousel-engine");
await Bun.write(resolve(scratch, "compare-entry.ts"), `
  import { createCarousel } from "../../src/components/carousel/index";
  import { windowedEngine } from "../../src/components/carousel/windowed-engine";
  Object.assign(window, { createCarousel, windowedEngine });`);
const output = await Bun.build({ entrypoints: [resolve(scratch, "compare-entry.ts")], target: "browser", format: "esm" });
if (!output.success) throw new Error(String(output.logs));
const script = await output.outputs[0]!.text();
const css = sass.compileString(directionArmsPrelude() + (await Bun.file("src/styles/main.scss").text()), sassOptions()).css;

const html = `<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/styles.css"><body style="margin:0;padding:20px">
<script type="module">
await import("/carousel.js");
const LIMIT = 1;
const frames = (n) => new Promise((done) => { const tick = () => n-- > 0 ? requestAnimationFrame(tick) : done(); tick(); });
const pairs = [];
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
    out[item.dataset.index] = { at, length, from, to, top: vertical ? box.left : box.top, height: vertical ? box.width : box.height,
      // Cut by the clip, or whole and rounded by its own box: what is painted is the corner.
      corner: (/round (.+)\\)$/.exec(getComputedStyle(item).clipPath)?.[1] ?? getComputedStyle(item).borderRadius) + " " + getComputedStyle(item).overflow,
      fade: parseFloat(getComputedStyle(item).getPropertyValue("--mtrl-carousel-fade") || "1"), label: item.getAttribute("aria-label") };
  }
  return out;
};
window.mount = async ({ variant, width, rtl, counts, painted, itemWidth }) => {
  for (const pair of pairs.splice(0)) { pair.native.destroy(); pair.engine.destroy(); }
  document.querySelectorAll(".host").forEach((host) => host.remove());
  for (const count of counts) {
    const make = (options) => {
      const host = document.createElement("div");
      host.className = "host";
      host.dir = rtl ? "rtl" : "ltr";
      host.style.cssText = "width:" + width + "px;height:200px;margin-bottom:8px";
      document.body.append(host);
      const slides = Array.from({ length: count }, (_, i) => {
        const content = document.createElement("div");
        content.style.cssText = "height:100%;background:hsl(" + (i * 67 + 20) % 360 + " 70% 45%)";
        return painted ? { title: i % 2 ? "Slide " + (i + 1) : "", content } : { title: i % 2 ? "Slide " + (i + 1) : "", description: "About " + (i + 1) };
      });
      const carousel = window.createCarousel({ variant, slides, itemWidth, ...options });
      host.append(carousel.element);
      const strip = carousel.element.querySelector(".mtrl-carousel__scroller");
      const scrollTo = strip.scrollTo;
      strip.scrollTo = function (options) { scrollTo.call(this, { ...options, behavior: "instant" }); };
      return carousel;
    };
    pairs.push({ count, native: make({}), engine: make({ engine: window.windowedEngine }) });
  }
  await frames(4);
};
window.compare = async (which) => {
  for (const { count, native, engine } of pairs) {
    const index = Math.max(0, Math.min(count - 1, which === "mid" ? count >> 1 : which < 0 ? count + which : which));
    native.goTo(index);
    engine.goTo(index);
  }
  // At rest: nothing has moved for ten frames.
  for (let last = "", still = 0; still < 10;) {
    await frames(1);
    const now = JSON.stringify(pairs.map(({ engine, native }) => [boxes(engine), boxes(native)]));
    still = now === last ? still + 1 : 0;
    last = now;
  }
  const rows = [];
  for (const { count, native, engine } of pairs) {
    const a = boxes(native), b = boxes(engine);
    const faults = [];
    let worst = 0;
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
      if (!a[key] || !b[key]) { faults.push((a[key] ? "engine" : "native") + " lacks slide " + key + " " + JSON.stringify(a[key] ?? b[key])); continue; }
      for (const field of ["at", "length", "from", "to", "height"]) {
        const off = Math.abs(a[key][field] - b[key][field]);
        worst = Math.max(worst, off);
        if (off > LIMIT) faults.push(key + "." + field + " native " + a[key][field].toFixed(2) + " engine " + b[key][field].toFixed(2));
      }
      if (a[key].corner !== b[key].corner) faults.push(key + ".corner native " + a[key].corner + " engine " + b[key].corner);
      if (Math.abs(a[key].fade - b[key].fade) > 0.02) faults.push(key + ".fade native " + a[key].fade + " engine " + b[key].fade);
      // The engine's names say the place and the total too: most of its slides are not in the page to be counted.
      const ordinal = (Number(key) + 1) + " of " + count;
      if (b[key].label !== (a[key].label === ordinal ? ordinal : a[key].label + ", " + ordinal)) faults.push(key + ".label " + a[key].label + " " + b[key].label);
    }
    const limit = native.element.classList.contains("mtrl-carousel--vertical") ? native.element.clientHeight : native.element.clientWidth;
    const margins = (shown) => [Math.min(...Object.values(shown).map(({ from }) => from)), limit - Math.max(...Object.values(shown).map(({ to }) => to))];
    const [ours, theirs] = [margins(b), margins(a)];
    for (const side of [0, 1]) if (Math.abs(ours[side] - theirs[side]) > LIMIT) faults.push("margin " + side + " native " + theirs[side].toFixed(2) + " engine " + ours[side].toFixed(2));
    if (native.getValue() !== engine.getValue()) faults.push("value native " + native.getValue() + " engine " + engine.getValue());
    rows.push({ count, worst, faults, shown: Object.keys(a).length, mounted: engine.slides.getElements().length });
  }
  return rows;
};
/** Where native has scrolled to, and the stop it was sent to. */
window.rounding = (wanted, index) => {
  const { native } = pairs.find(({ count }) => count === wanted);
  return [native.element.querySelector(".mtrl-carousel__scroller").scrollLeft, parseFloat(native.element.querySelectorAll(".mtrl-carousel__snap")[index].style.right)];
};
window.hosts = () => pairs.map(({ count, native, engine }) => ({ count, boxes: [native, engine].map(({ element }) => {
  const { left, top, width, height } = element.getBoundingClientRect();
  return { x: left + scrollX, y: top + scrollY, width, height };
}) }));
/** How many pixels of a pair have no like within a pixel in the other. */
window.unlike = async (data) => {
  const image = new Image();
  image.src = "data:image/png;base64," + data;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  context.drawImage(image, 0, 0);
  return window.hosts().map(({ count, boxes }) => {
    // Two pixels of the page on each side, so that what hangs out of the strip counts.
    const [a, b] = boxes.map(({ x, y, width, height }) => context.getImageData(Math.round(x) - 2, Math.round(y) - 2, Math.round(width) + 4, Math.round(height) + 4));
    // An edge between two pixels paints their mix: a pixel is like the other's when
    // it is within what the other has around it.
    const near = (from, to, at) => {
      for (let i = 0; i < 3; i++) {
        let least = 255, most = 0;
        for (const dy of [0, -1, 1]) for (const dx of [0, -1, 1]) {
          const other = at + (dy * a.width + dx) * 4;
          if (other < 0 || other >= to.data.length) continue;
          least = Math.min(least, to.data[other + i]);
          most = Math.max(most, to.data[other + i]);
        }
        const value = from.data[at + i];
        if (value < least - 24 || value > most + 24) return false;
      }
      return true;
    };
    let unlike = 0, where = "";
    for (let at = 0; at < a.data.length; at += 4) {
      if (near(a, b, at) && near(b, a, at)) continue;
      unlike++;
      where ||= ((at / 4) % a.width - 2) + "," + (Math.floor(at / 4 / a.width) - 2);
    }
    return { count, unlike, where };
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

// The rows that differ, each by its name and for its own cause: native rests off
// its stop. A row is let through only while native is at this number for this
// stop and differs in exactly these ways, the engine's numbers with them. Nothing
// else is let through, and neither is one of these once it changes.
interface Known { index: number; scrolled: number; stop: number; faults: string[]; cause: string }
const KNOWN: Record<string, Known> = {
  "webkit multi-browse 900 rtl count 8 slide -1": {
    index: 7, scrolled: -1386, stop: 1385.667, faults: ["1386 pixels"],
    cause: "WebKit scrolls RTL to whole pixels: native paints the last slide at 17 px from the edge, the engine at 16",
  },
  "webkit multi-browse 719.5 rtl no-preference count 8 slide 0": {
    index: 0, scrolled: -1, stop: 0,
    faults: [
      "0.at native 445.77 engine 444.42", "0.from native 448.73 engine 447.08", "0.to native 704.55 engine 703.50",
      "1.at native 181.47 engine 179.99", "1.from native 183.97 engine 182.66", "1.to native 440.72 engine 439.07",
      "2.to native 175.96 engine 174.65", "margin 1 native 15.45 engine 16.50", "1318 pixels",
    ],
    cause: "WebKit rests native at -1, RTL in a width between whole pixels",
  },
  "webkit multi-browse 905.75 rtl no-preference count 3 slide 0": {
    index: 0, scrolled: -1, stop: 0,
    faults: [
      "0.at native 610.09 engine 595.76", "0.from native 745.43 engine 598.43", "0.to native 771.41 engine 889.75", "0.fade native 0.073 engine 0.982",
      "1.at native 305.43 engine 296.43", "1.from native 305.43 engine 299.09", "1.to native 602.08 engine 590.42",
      "2.at native 0.76 engine -2.91", "2.from native 0.76 engine -0.24", "2.to native 297.42 engine 291.08",
      "margin 0 native 0.76 engine -0.24", "margin 1 native 134.59 engine 16.25", "52866 pixels",
    ],
    cause: "WebKit rests native at -1, RTL in a width between whole pixels, and with three slides that shrinks the first one",
  },
};
for (const [variant, motion, stops] of [
  ["hero", "no-preference", [992, 3592, 20232]], ["hero", "reduce", [1136, 3976, 22152]], ["hero-center", "reduce", [1136, 3976, 22152]],
] as const) [3, 8, 40].forEach((count, i) => {
  const stop = stops[i]!;
  KNOWN[`chromium ${variant} 560.25 rtl ${motion} count ${count} slide -1`] = {
    index: count - 1, scrolled: 1 - stop, stop,
    faults: motion === "reduce"
      ? [`${count - 1}.from native 15.24 engine 16.25`, "margin 0 native 15.24 engine 16.25"]
      : [`${count - 1}.to native 511.25 engine 512.25`],
    cause: "Chromium rests native a pixel short of its last stop, RTL in a width between whole pixels",
  };
});
/** Reports a row, and returns whether it is a fault. */
const report = async (page: Page, label: string, count: number, faults: string[], unlike: number, where: string): Promise<boolean> => {
  const all = [...faults, ...(unlike ? [`${unlike} pixels`] : [])];
  const known = KNOWN[label];
  if (!known) {
    if (all.length) console.log(`FAIL ${label}: ${all.slice(0, 4).join("; ")}${unlike ? `, unlike native's, the first at ${where}` : ""}`);
    return all.length > 0;
  }
  seen.add(label);
  const [scrolled, stop] = await page.evaluate(([count, index]) => (window as never as { rounding: (count: number, index: number) => [number, number] }).rounding(count!, index!), [count, known.index]);
  if (scrolled === known.scrolled && Math.abs(stop - known.stop) < 0.01 && JSON.stringify(all) === JSON.stringify(known.faults)) {
    console.log(`KNOWN ${label}: native at ${scrolled} for a stop at ${stop}. ${known.cause}.`);
    return false;
  }
  console.log(`FAIL ${label}: the known difference has changed. Native is at ${scrolled} for ${stop}, and differs in ${JSON.stringify(all)}. Known: ${JSON.stringify(known)}`);
  return true;
};
const seen = new Set<string>();
const variants = ["multi-browse", "uncontained", "hero", "hero-center", "full-screen"].filter((variant) => !process.env.VARIANT || process.env.VARIANT === variant);

type Row = { count: number; worst: number; faults: string[]; shown: number; mounted: number };
let faulty = 0;
try {
  for (const name of (process.env.ENGINES ?? "chromium").split(",")) {
    const browser = await ({ chromium, firefox, webkit } as Record<string, typeof chromium>)[name]!.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1200, height: 800 } });
      page.on("pageerror", (error) => { faulty++; console.log(name, "page error", error.message); });
      await page.goto(`http://127.0.0.1:${server.port}/`);
      await page.waitForFunction(() => (window as never as { ready?: boolean }).ready);
      let cases = 0, worst = 0, mounted = 0;
      for (const variant of variants) for (const width of [360, 900]) for (const rtl of [false, true]) {
        await page.evaluate((options) => (window as never as { mount: (o: unknown) => Promise<void> }).mount(options), { variant, width, rtl, counts: [1, 3, 5, 8, 40, 200] });
        for (const which of [0, 1, "mid", -2, -1]) {
          const rows = await page.evaluate((which) => (window as never as { compare: (w: unknown) => Promise<unknown> }).compare(which), which) as Row[];
          for (const row of rows) {
            cases++;
            worst = Math.max(worst, row.worst);
            mounted = Math.max(mounted, row.mounted);
            if (!row.shown) row.faults.push("nothing shows");
            if (row.faults.length) { faulty++; console.log(`FAIL ${name} ${variant} ${width} ${rtl ? "rtl" : "ltr"} count ${row.count} slide ${which}: ${row.faults.slice(0, 4).join("; ")}`); }
          }
        }
      }
      // The picture: at the start, the middle and the end.
      let pictures = 0;
      for (const variant of variants) for (const width of [360, 900]) for (const rtl of [false, true]) {
        await page.evaluate((options) => (window as never as { mount: (o: unknown) => Promise<void> }).mount(options), { variant, width, rtl, counts: [1, 3, 8, 40], painted: true });
        for (const which of [0, "mid", -1]) {
          await page.evaluate((which) => (window as never as { compare: (w: unknown) => Promise<unknown> }).compare(which), which);
          const data = (await page.screenshot({ fullPage: true })).toString("base64");
          const rows = await page.evaluate((data) => (window as never as { unlike: (d: string) => Promise<Array<{ count: number; unlike: number; where: string }>> }).unlike(data), data);
          for (const row of rows) {
            pictures++;
            if (await report(page, `${name} ${variant} ${width} ${rtl ? "rtl" : "ltr"} count ${row.count} slide ${which}`, row.count, [], row.unlike, row.where)) faulty++;
          }
        }
      }
      // Widths between whole pixels, and reduced motion, whose keylines can leave slivers inside the strip.
      for (const reducedMotion of ["no-preference", "reduce"] as const) {
        await page.emulateMedia({ reducedMotion });
        for (const variant of variants) for (const width of [560.25, 719.5, 905.75]) for (const rtl of [false, true]) {
          await page.evaluate((options) => (window as never as { mount: (o: unknown) => Promise<void> }).mount(options), { variant, width, rtl, counts: [3, 8, 40], painted: true });
          for (const which of [0, -1]) {
            const boxes = await page.evaluate((which) => (window as never as { compare: (w: unknown) => Promise<unknown> }).compare(which), which) as Row[];
            const data = (await page.screenshot({ fullPage: true })).toString("base64");
            const rows = await page.evaluate((data) => (window as never as { unlike: (d: string) => Promise<Array<{ count: number; unlike: number; where: string }>> }).unlike(data), data);
            for (const [i, row] of rows.entries()) {
              pictures++;
              const label = `${name} ${variant} ${width} ${rtl ? "rtl" : "ltr"} ${reducedMotion} count ${row.count} slide ${which}`;
              if (await report(page, label, row.count, boxes[i]!.faults, row.unlike, row.where)) faulty++;
            }
          }
        }
      }
      await page.emulateMedia({ reducedMotion: "no-preference" });
      for (const label of Object.keys(KNOWN)) {
        const [engine, variant] = label.split(" ");
        if (engine === name && variants.includes(variant!) && !seen.has(label)) { faulty++; console.log(`FAIL ${label}: the known row was not run`); }
      }
      console.log(`${name}: ${pictures} pictures`);
      console.log(`${name}: ${cases} cases, worst difference ${worst.toFixed(3)} px, at most ${mounted} slides mounted`);
    } finally { await browser.close(); }
  }
} finally { server.stop(true); }
console.log(faulty ? `${faulty} faults` : "no faults");
process.exit(faulty ? 1 : 0);
