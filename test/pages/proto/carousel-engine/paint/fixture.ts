import { createCarousel } from "../src/components/carousel/index";
import { createBottomSheet } from "../src/components/bottom-sheet/index";
import { createDialog } from "../src/components/dialog/index";
import { createProtoCarousel, records, type ProtoReadout } from "../test/pages/proto/carousel-engine/carousel";
import { createScrollField } from "../test/pages/proto/carousel-engine/picker-scroll";

const levels = [36, 94, 152, 210];
const colour = (id: number) => [levels[id >> 4], levels[(id >> 2) & 3], levels[id & 3]].join(",");
const idOf = (slide: Element) => Number(slide.querySelector("img")?.alt?.match(/\d+/)?.[0] ?? 0) - 1;
const tags = Array.from({ length: 64 }, (_, id) =>
  `.mtrl-carousel__item[data-paint-id="${id}"] { --paint-id: rgb(${colour(id)}) }`);
const style = document.createElement("style");
style.textContent = tags.join("\n");
document.head.append(style);

const options = new URLSearchParams(location.search);
const count = Number(options.get("count") ?? 64);
const rtl = options.has("rtl");
const loop = options.has("loop");
const engineHost = document.querySelector<HTMLElement>("#engine")!;
const nativeHost = document.querySelector<HTMLElement>("#native")!;
for (const host of [nativeHost, engineHost]) {
  host.dir = rtl ? "rtl" : "ltr";
  host.style.zoom = options.get("zoom") ?? "1";
  new MutationObserver(changes => {
    const retag = (slide: Element | null) => {
      if (!slide) return;
      const id = idOf(slide);
      if (id >= 0) slide.setAttribute("data-paint-id", String(id % 24));
    };
    for (const change of changes) {
      if (change.type === "attributes") retag((change.target as Element).closest(".mtrl-carousel__item"));
      for (const node of change.addedNodes) {
        if (node instanceof HTMLElement) {
          retag(node.closest(".mtrl-carousel__item"));
          for (const slide of node.querySelectorAll(".mtrl-carousel__item")) retag(slide);
        }
      }
    }
  }).observe(host, { subtree: true, childList: true, attributes: true, attributeFilter: ["alt"] });
}
const native = createCarousel({ variant: "multi-browse", slides: records(count) });
native.element.style.height = "100%";
nativeHost.append(native.element);
const scroller = nativeHost.querySelector<HTMLElement>(".mtrl-carousel__scroller")!;
let reading: ProtoReadout;
const proto = createProtoCarousel({
  container: engineHost, recordCount: count, loop, rtl, landing: "B", omega: 20,
  onReadout(value) { reading = value; },
});
const inputs: Array<{ host: string; type: string; pointer: string; trusted: boolean; time: number }> = [];
for (const host of [nativeHost, engineHost]) {
  for (const type of ["pointerdown", "pointerup", "pointercancel", "wheel"]) {
    host.addEventListener(type, event => {
      inputs.push({ host: host.id, type, pointer: (event as PointerEvent).pointerType,
        trusted: event.isTrusted, time: event.timeStamp });
    }, { capture: true, passive: true });
  }
}
let maxShells = 0;
const countShells = () => { maxShells = Math.max(maxShells, engineHost.querySelectorAll("[data-index]").length); };
new MutationObserver(countShells).observe(engineHost, { childList: true, subtree: true });
countShells();
const active = (host: HTMLElement) => {
  const bounds = host.getBoundingClientRect();
  return [...host.querySelectorAll<HTMLElement>(".mtrl-carousel__item[data-paint-id]")].filter(slide => {
    const rect = slide.getBoundingClientRect();
    return rect.left <= bounds.left + bounds.width / 2 && rect.right >= bounds.left + bounds.width / 2;
  }).sort((a,b) => Math.abs(a.getBoundingClientRect().x + a.getBoundingClientRect().width / 2 - bounds.x - bounds.width / 2) -
    Math.abs(b.getBoundingClientRect().x + b.getBoundingClientRect().width / 2 - bounds.x - bounds.width / 2))[0];
};

const selections: Array<{ value: number; final: boolean }> = [];
let modal: ReturnType<typeof createBottomSheet> | ReturnType<typeof createDialog>;
const createModal = (kind: "sheet" | "dialog") => {
  const body = document.createElement("div");
  body.className = "probe-modal-body";
  body.innerHTML = '<header>Scroll this area</header><div class="pad"></div><div class="field"></div><div class="pad"></div><button>Done</button>';
  const field = createScrollField({
    prefix: "mtrl", unit: "hour", label: "Hour", values: Array.from({ length: 24 }, (_, value) => value),
    value: 9, text: value => String(value).padStart(2, "0"), allowed: () => true,
    onSelect: (value, final) => selections.push({ value, final }),
  });
  body.querySelector(".field")!.append(field.element);
  if (kind === "sheet") modal = createBottomSheet({ title: "Probe sheet", content: body, initialState: "expanded" });
  else {
    const dialog = createDialog({ title: "Probe dialog", content: '<div data-probe-slot></div>' });
    modal = dialog;
    dialog.element.querySelector("[data-probe-slot]")!.replaceWith(body);
    modal.open();
  }
  selections.length = 0;
};

Object.assign(window, {
  probe: {
    state: () => ({
      engine: proto.engine.position, native: scroller.scrollLeft, index: reading?.index,
      nativeIndex: native.getCurrentSlide(), phase: reading?.phase, folds: reading?.folds,
      release: reading?.releaseSpeed, mounted: engineHost.querySelectorAll("[data-index]").length,
      nativeMounted: nativeHost.querySelectorAll(".mtrl-carousel__item").length, maxShells, pageY: scrollY,
      lap: proto.lap, inputs: [...inputs], time: performance.now(),
      images: [...document.querySelectorAll<HTMLImageElement>(".mtrl-carousel__image")].filter(img => {
        const rect = img.getBoundingClientRect(); return rect.right > 0 && rect.left < innerWidth;
      }).map(img => ({ alt: img.alt, complete: img.complete, width: img.naturalWidth })).slice(0, 35),
    }),
    visibleReady: (key: string) => active(key === "engine" ? engineHost : nativeHost)
      ?.querySelector("img")?.decode(),
    jump: (index: number) => proto.goTo(index),
    next: () => proto.next(),
    createModal,
    selections: () => [...selections],
    async fault(key: string, kind: string) {
      const host = key === "engine" ? engineHost : nativeHost;
      const shade = document.createElement("div");
      shade.className = "fault-shade";
      let previous: HTMLElement | undefined;
      const start = performance.now();
      await new Promise<void>(resolve => {
        const frame = () => {
          const slide = active(host);
          if (slide && slide !== previous) {
            previous = slide;
            slide.append(shade);
            if (kind === "stale") shade.style.background = "url(/fault/23.jpg) center / cover";
            else shade.style.background = kind === "half"
              ? "linear-gradient(transparent 50%, white 50%)" : "white";
          }
          if (performance.now() - start < 100) requestAnimationFrame(frame);
          else { shade.remove(); resolve(); }
        };
        frame();
      });
    },
    stall(ms: number) {
      const until = performance.now() + ms;
      while (performance.now() < until) { /* block rendering deliberately */ }
    },
  },
});
