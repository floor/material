// test/pages/proto/carousel-engine/phone.ts
//
// The phone page: one engine carousel, large touch targets, the same readout.
import { createProtoCarousel, type ProtoReadout } from "./carousel";

const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const countSelect = byId<HTMLSelectElement>("count");
const loopInput = byId<HTMLInputElement>("loop");
const rtlInput = byId<HTMLInputElement>("rtl");
const host = byId<HTMLDivElement>("engine");
const readout = byId<HTMLDivElement>("engine-readout");
const compare = byId<HTMLButtonElement>("compare");
const nativeHost = byId<HTMLDivElement>("native");
const label = byId<HTMLDivElement>("commit");
label.textContent = `commit ${(window as unknown as { __COMMIT__?: string }).__COMMIT__ ?? "unknown"}`;
let comparing = false;

let engine: ReturnType<typeof createProtoCarousel> | null = null;
const mount = (): void => {
  engine?.destroy();
  host.replaceChildren();
  host.style.direction = rtlInput.checked ? "rtl" : "ltr";
  engine = createProtoCarousel({
    recordCount: Number(countSelect.value),
    loop: loopInput.checked,
    rtl: rtlInput.checked,
    landing: "B",
    omega: 20,
    container: host,
    onReadout: (value: ProtoReadout) => {
      readout.textContent = `slide ${String(value.index)} · mounted ${String(value.mounted)} · ${String(value.velocity)} px/s · largest step ${String(value.largestStep)} px · release ${String(value.releaseSpeed)} → first frame ${String(value.afterRelease)} px/s · peak ${String(value.peak)} px/s · rest ${String(value.restMs)} ms · ${value.phase} · folds ${String(value.folds)}`;
    },
  });
};
for (const control of [countSelect, loopInput, rtlInput]) control.addEventListener("change", mount);
compare.addEventListener("click", async () => {
  comparing = !comparing;
  nativeHost.style.display = comparing ? "" : "none";
  compare.textContent = comparing ? "Hide today's carousel" : "Compare with today";
  if (!comparing) { nativeHost.replaceChildren(); return; }
  const { createCarousel } = await import("../../../../src/components/carousel/index");
  const all = (await import("./carousel")).records(Number(countSelect.value));
  const today = createCarousel({ variant: "multi-browse", slides: all.map((record) => ({ image: record.image, alt: record.alt, title: record.title })) });
  (today.element as HTMLElement).style.height = "100%";
  nativeHost.append(today.element);
});
byId<HTMLButtonElement>("next").addEventListener("click", () => engine?.next());
byId<HTMLButtonElement>("prev").addEventListener("click", () => engine?.prev());
mount();
