import { createProtoCarousel, type ProtoReadout } from "./carousel";

type Settings = { items: string; dir: "ltr" | "rtl"; engineLanding: "A" | "B" };
type Anchor = { index: number };
const host = document.querySelector<HTMLElement>("#engine")!;
const notify = (data: object) => parent.postMessage({ ...data, build: "engine" }, location.origin);
const readoutLog: ProtoReadout[] = [];
let engine: ReturnType<typeof createProtoCarousel> | undefined;
let settings: Settings | undefined;
let pointer: number | undefined;
let released = false;
let timer: ReturnType<typeof setTimeout>;
let sawMotion = false;
const latest = () => readoutLog.at(-1);
const snapshot = () => ({ index: latest()?.index ?? 0, ...settings });

function showRelease(frame: ProtoReadout) {
  if (!released) return;
  released = false;
  const hand = Math.abs(frame.releaseSpeed), peak = Math.abs(frame.peak);
  const ratio = hand < 20 ? " · no throw" : peak ? ` (${(peak / hand).toFixed(2)}×)` : "";
  notify({
    type: "stage-result",
    duration: `${Math.round(frame.restMs)} ms`,
    peak: `${Math.round(peak)} / ${Math.round(hand)} px/s${ratio}`,
    landing: `Slide ${frame.index + 1}`,
    note: "Duration, speed and landing are from the prototype’s own readout.",
  });
}

function configure(next: Settings, anchor?: Anchor) {
  if (settings?.items === next.items && settings.dir === next.dir && settings.engineLanding === next.engineLanding) return;
  const index = anchor?.index ?? snapshot().index;
  settings = { ...next };
  clearTimeout(timer);
  pointer = undefined;
  released = false;
  sawMotion = false;
  readoutLog.length = 0;
  engine?.destroy();
  host.replaceChildren();
  host.dir = next.dir;
  engine = createProtoCarousel({
    recordCount: Number(next.items),
    loop: false,
    rtl: next.dir === "rtl",
    landing: next.engineLanding,
    omega: 20,
    container: host,
    onReadout(frame) {
      readoutLog.push(frame);
      if (readoutLog.length > 2000) readoutLog.splice(0, 1000);
      if (frame.phase === "decay" || frame.phase === "settle") sawMotion = true;
      if (sawMotion && frame.phase === "idle") showRelease(frame);
    },
  });
  if (index > 0) engine.goTo(Math.min(Number(next.items) - 1, index));
}

host.addEventListener("pointerdown", event => {
  pointer = event.pointerId;
  clearTimeout(timer);
  released = false;
  sawMotion = false;
}, true);
document.addEventListener("pointerup", event => {
  if (event.pointerId !== pointer) return;
  pointer = undefined;
  released = true;
  timer = setTimeout(() => {
    const frame = latest();
    if (frame?.phase === "idle") showRelease(frame);
  }, 100);
}, true);
const builds = await fetch("./builds.json").then(response => response.json());
Object.assign(window, {
  __COMMIT__: builds.engine,
  carouselStage: { build: "engine", configure, snapshot },
  protoEngine: { goTo: (index: number) => engine?.goTo(index), position: () => engine?.position ?? 0 },
  readoutLog,
});
if (parent === window) {
  const params = new URLSearchParams(location.search);
  const items = params.get("items") ?? "8";
  configure({ items: ["8","40","200"].includes(items) ? items : "8",
    dir: params.get("dir") === "rtl" ? "rtl" : "ltr",
    engineLanding: params.get("engineLanding") === "A" ? "A" : "B" });
}
notify({ type: "stage-ready" });
