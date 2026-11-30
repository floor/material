// test/pages/proto/carousel-engine/page.ts
//
// Wires the prototype page: today's carousel and the synthetic engine over
// the same records, the controls, the readouts and the show-all list.
import { createCarousel } from "../../../../src/components/carousel/index";
import { createProtoCarousel, records, type ProtoReadout } from "./carousel";

const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const countSelect = byId<HTMLSelectElement>("count");
const loopInput = byId<HTMLInputElement>("loop");
const rtlInput = byId<HTMLInputElement>("rtl");
const landingSelect = byId<HTMLSelectElement>("landing");
const omegaSelect = byId<HTMLSelectElement>("omega");
const nativeHost = byId<HTMLDivElement>("native");
const engineHost = byId<HTMLDivElement>("engine");
const nativeReadout = byId<HTMLDivElement>("native-readout");
const engineReadout = byId<HTMLDivElement>("engine-readout");
const showAllList = byId<HTMLUListElement>("show-all-list");
const showAllCount = byId<HTMLAnchorElement>("show-all-count");

let engine: ReturnType<typeof createProtoCarousel> | null = null;
let today: ReturnType<typeof createCarousel> | null = null;

const renderShowAll = (count: number): void => {
  showAllList.replaceChildren();
  showAllCount.textContent = `${String(count)} items`;
  const all = records(count);
  for (const [index, record] of all.entries()) {
    const item = document.createElement("li");
    const link = document.createElement("a");
    link.href = "#show-all";
    link.textContent = record.title;
    link.dataset.index = String(index);
    item.append(link);
    showAllList.append(item);
  }
};

const mount = (): void => {
  const count = Number(countSelect.value);
  const loop = loopInput.checked;
  const rtl = rtlInput.checked;
  for (const host of [nativeHost, engineHost]) {
    host.replaceChildren();
    host.style.direction = rtl ? "rtl" : "ltr";
  }
  const all = records(count);
  today?.destroy();
  engine?.destroy();
  engineHost.style.background = "#e8def8";
  today = createCarousel({ variant: "multi-browse", slides: all.map((record) => ({ image: record.image, alt: record.alt, title: record.title })) });
  const element = today.element as HTMLElement;
  element.style.height = "100%";
  nativeHost.append(element);
  const updateNative = (): void => {
    const scroller = element.querySelector(".mtrl-carousel__scroller") as HTMLElement | null;
    if (!scroller) return;
    nativeReadout.textContent = `native slide ${String(today?.getCurrentSlide() ?? 0)} · scroll ${String(Math.round(scroller.scrollLeft))} / ${String(scroller.scrollWidth - scroller.clientWidth)} px · slides in DOM: all ${String(count)}`;
  };
  updateNative();
  element.querySelector(".mtrl-carousel__scroller")?.addEventListener("scroll", updateNative, { passive: true });
  engine = createProtoCarousel({
    recordCount: count,
    loop,
    rtl,
    landing: (landingSelect.value as "A" | "B"),
    omega: Number(omegaSelect.value),
    container: engineHost,
    onReadout: (readout: ProtoReadout) => {
      engineReadout.textContent = `slide ${String(readout.index)} · mounted ${String(readout.mounted)} · ${String(readout.velocity)} px/s · largest step ${String(readout.largestStep)} px · release ${String(readout.releaseSpeed)} → first frame ${String(readout.afterRelease)} px/s · peak ${String(readout.peak)} px/s · rest ${String(readout.restMs)} ms · ${readout.phase} · folds ${String(readout.folds)}`;
      document.documentElement.dataset.loop = String(loop);
      const title = document.querySelectorAll("h2")[1];
      if (title) title.textContent = `Engine (synthetic, windowed${loop ? ", loop" : ""})`;
    },
  });
  renderShowAll(count);
};

for (const control of [countSelect, loopInput, rtlInput, landingSelect, omegaSelect]) {
  control.addEventListener("change", mount);
}
byId<HTMLButtonElement>("next").addEventListener("click", () => engine?.next());
byId<HTMLButtonElement>("prev").addEventListener("click", () => engine?.prev());
const commit = (window as unknown as { __COMMIT__?: string }).__COMMIT__ ?? "unknown";
const stamp = document.createElement("div");
stamp.style.cssText = "margin-top:12px;font:12px ui-monospace,monospace;color:#49454f";
stamp.textContent = `commit ${commit}`;
document.body.append(stamp);
mount();
