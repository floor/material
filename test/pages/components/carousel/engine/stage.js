const params = new URLSearchParams(location.search);
const choice = params.get("build");
const product = choice === "engine-product";
const build = product || choice === "next" ? choice : "throw";
const root = document.querySelector("#host");
const sheet = document.createElement("link");
sheet.rel = "stylesheet";
const assets = new URL(build === "throw" ? "./builds/throw/" : "../../../../../dist/", location.href);
sheet.href = new URL("styles.css", assets).href;
const styled = new Promise((resolve, reject) => {
  sheet.addEventListener("load", resolve, { once: true });
  sheet.addEventListener("error", reject, { once: true });
});
document.head.append(sheet);

let carousel;
let scroller;
let config;
let cleanup;
let record;
let timeout;
const notify = (data) => parent.postMessage({ ...data, build }, location.origin);
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const number = (value) => Number.isFinite(value) ? Math.round(value).toLocaleString("en") : "—";

function snapshot() {
  return { index: carousel?.getCurrentSlide() ?? 0, layout: config?.layout, dir: config?.dir,
    items: config?.items, productLoop: config?.productLoop, offset: product ? undefined : scroller?.[config?.layout === "full-screen" ? "scrollTop" : "scrollLeft"] };
}
function configure(next, anchor) {
  const reflow = !config || ["layout", "items", "dir"].some(key => config[key] !== next[key])
    || (product && config.productLoop !== next.productLoop);
  const releaseChanged = config && (config.curve !== next.curve || config.landing !== next.landing);
  if (releaseChanged) { clearTimeout(timeout); record = null; }
  config = { ...next };
  if (reflow) mount(anchor);
  if (build === "throw" && carousel) {
    carousel.element.dataset.throwCurve = next.curve;
    if (next.landing === "compose") carousel.element.dataset.throwLanding = "compose";
    else delete carousel.element.dataset.throwLanding;
  }
}
function mount(anchor) {
  clearTimeout(timeout);
  cleanup?.abort();
  carousel?.destroy();
  record = null;
  document.documentElement.dir = config.dir;
  const count = Number(config.items);
  const initialSlide = Math.max(0, Math.min(count - 1, anchor?.index ?? (config.layout === "hero-center" ? Math.floor(count / 2) : 0)));
  const palette = ["#4c3580", "#126861", "#7d3e56", "#3b567e", "#685425", "#3f6950"];
  const slides = Array.from({ length: count }, (_, index) => {
    const title = `Slide ${index + 1}`;
    if (product) return { image: `../slides/slide-${index % 6 + 1}.svg`, alt: "", title };
    const content = document.createElement("div");
    content.className = "test-slide";
    content.style.setProperty("--swatch", palette[index % palette.length]);
    const label = document.createElement("span");
    label.textContent = title;
    content.append(label);
    return { content, title };
  });
  carousel = createCarousel({
    variant: config.layout, slides, initialSlide, ariaLabel: "Carousel under test",
    ...(product ? { engine: windowedEngine, loop: config.productLoop === "1" } : {}),
  });
  root.replaceChildren(carousel.element);
  scroller = root.querySelector(".mtrl-carousel__scroller");
  document.documentElement.dataset.layout = config.layout;
  cleanup = new AbortController();
  if (product) {
    const mounted = carousel;
    let previousLanding, previousCount;
    const report = () => {
      const { slides } = mounted;
      const count = slides.getElements().length;
      const landing = `Slide ${mounted.getValue() + 1} of ${slides.getCount()}`;
      if (!count || (previousLanding === landing && previousCount === count)) return;
      previousLanding = landing;
      previousCount = count;
      notify({
        type: "stage-result", landing,
        note: `${count} slides mounted. The windowed engine does not expose release timings.`,
      });
    };
    const observer = new MutationObserver(report);
    observer.observe(scroller, { childList: true, subtree: true });
    cleanup.signal.addEventListener("abort", () => observer.disconnect(), { once: true });
    mounted.on("change", report);
    report();
    return;
  }
  watchRelease(scroller, cleanup.signal);
  if (Number.isFinite(anchor?.offset) && anchor.layout === config.layout && anchor.dir === config.dir && anchor.items === config.items) {
    const target = scroller;
    const axis = config.layout === "full-screen" ? "scrollTop" : "scrollLeft";
    requestAnimationFrame(() => { if (scroller === target) target[axis] = anchor.offset; });
  }
}
function watchRelease(target, signal) {
  const axis = config.layout === "full-screen" ? "clientY" : "clientX";
  const position = axis === "clientY" ? "scrollTop" : "scrollLeft";
  const native = Object.getOwnPropertyDescriptor(Element.prototype, position);
  const listen = (element, type, listener, options) => element.addEventListener(type, listener, { ...options, signal });

  function begin(pointer, coord) {
    clearTimeout(timeout);
    if (build === "throw") {
      delete carousel.element.dataset.throwDuration;
      delete carousel.element.dataset.throwHand;
    }
    record = { pointer, moves: [[performance.now(), coord]], peak: 0, travelled: 0, writes: 0 };
  }
  function move(pointer, coord) {
    if (record?.pointer !== pointer || record.released) return;
    const at = performance.now();
    record.moves.push([at, coord]);
    while (record.moves.length > 2 && record.moves[1][0] < at - 100) record.moves.shift();
  }
  function release(pointer) {
    if (record?.pointer !== pointer || record.released) return;
    const at = performance.now();
    const [first, ...moves] = record.moves;
    const last = moves.at(-1);
    record.estimatedHand = last && at - last[0] < 100 && last[0] > first[0]
      ? Math.abs(last[1] - first[1]) * 1000 / (last[0] - first[0])
      : 0;
    Object.assign(record, { released: true, at, lastAt: at, lastX: target[position] });
    schedule();
  }
  function measure(value) {
    if (!record?.released) return;
    const at = performance.now();
    const delta = Math.abs(value - record.lastX);
    if (delta === 0) return;
    const elapsed = at - record.lastAt;
    if (elapsed >= 4) {
      record.peak = Math.max(record.peak, delta * 1000 / elapsed);
      record.lastAt = at;
      record.lastX = value;
      record.travelled += delta;
    }
    record.writes++;
    schedule();
  }
  function schedule() {
    clearTimeout(timeout);
    timeout = setTimeout(finish, 200);
  }
  function finish() {
    if (!record?.released) return;
    const gesture = record;
    record = null;
    const { throwDuration, throwHand } = carousel.element.dataset;
    const duration = throwDuration === undefined ? gesture.lastAt - gesture.at : Number(throwDuration);
    const hand = throwHand === undefined ? gesture.estimatedHand : Number(throwHand);
    const ratio = hand < 20 ? " · no throw"
      : gesture.travelled > 0 ? ` (${(gesture.peak / hand).toFixed(2)}×)` : "";
    const details = throwDuration === undefined
      ? "Observed release. Hand speed is estimated from input events."
      : "Programmed duration and driver hand speed. Peak uses applied release writes.";
    notify({
      type: "stage-result",
      duration: `${number(duration)} ms`,
      peak: gesture.travelled > 0 ? `${number(gesture.peak)} / ${number(hand)} px/s${ratio}` : `— / ${number(hand)} px/s${ratio}`,
      landing: `Slide ${snapshot().index + 1}`,
      note: `${details}${reduced() ? " Reduced motion is on." : ""}`,
    });
  }

  if (native?.get && native?.set) Object.defineProperty(target, position, {
    configurable: true,
    get() { return native.get.call(this); },
    set(value) {
      native.set.call(this, value);
      measure(native.get.call(this));
    },
  });
  listen(target, "scroll", () => {
    if (record?.pointer === "touch" || !record?.writes) measure(target[position]);
  }, { passive: true });
  listen(target, "pointerdown", event => {
    if (event.pointerType !== "touch" && event.button === 0) begin(event.pointerId, event[axis]);
  }, { capture: true });
  listen(document, "pointermove", event => move(event.pointerId, event[axis]), { capture: true, passive: true });
  for (const type of ["pointerup", "pointercancel"]) {
    listen(document, type, event => release(event.pointerId), { capture: true, passive: true });
  }
  listen(target, "touchstart", event => begin("touch", event.touches[0]?.[axis]), { passive: true });
  listen(target, "touchmove", event => move("touch", event.touches[0]?.[axis]), { passive: true });
  for (const type of ["touchend", "touchcancel"]) listen(target, type, () => release("touch"), { passive: true });
}

let createCarousel;
let windowedEngine;
try {
  const [module] = await Promise.all([import(new URL("components/carousel/index.js", assets).href), styled]);
  createCarousel = module.createCarousel;
  if (product) ({ windowedEngine } = await import(new URL("components/carousel/windowed-engine.js", assets).href));
  window.carouselStage = { build, snapshot, configure, productCurve: params.get("productCurve") ?? "built" };
  if (parent === window) configure(Object.fromEntries(params));
  notify({ type: "stage-ready" });
} catch (error) {
  const element = document.querySelector("#error");
  element.hidden = false;
  element.textContent = `Could not load the ${build} build. ${error.message}`;
  notify({ type: "stage-result", note: element.textContent });
  throw error;
}
