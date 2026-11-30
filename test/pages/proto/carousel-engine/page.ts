// test/pages/proto/carousel-engine/page.ts
//
// Wires the prototype page: today's carousel and the synthetic engine over
// the same records, the controls, the readouts and the show-all list.
import { createCarousel } from "../../../../src/components/carousel/index";
import { createProtoCarousel, records, setLargeImages, setPlainImages, type ProtoReadout } from "./carousel";
import { createScrollField } from "./picker-scroll";

const byId = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const countSelect = byId<HTMLSelectElement>("count");
const loopInput = byId<HTMLInputElement>("loop");
const rtlInput = byId<HTMLInputElement>("rtl");
const largeInput = byId<HTMLInputElement>("large");
const photosSelect = byId<HTMLSelectElement>("photos");
const landingSelect = byId<HTMLSelectElement>("landing");
const omegaSelect = byId<HTMLSelectElement>("omega");
const nativeHost = byId<HTMLDivElement>("native");
const engineHost = byId<HTMLDivElement>("engine");
// ?native=0 skips the comparison carousel entirely: the cases that only drive
// the engine do not need 10,000 native slides built beside it.
const noNative = new URLSearchParams(location.search).get("native") === "0";
// ?labels=0 hides the DOM title overlays: a picture-only strip, for the fold's
// byte-identical frame (the SVG numbers are images and rasterize the same).
const noLabels = new URLSearchParams(location.search).get("labels") === "0";
if (noLabels) document.documentElement.dataset.labels = "0";
// ?plain=0 serves the images with no number in them: a strip with no glyphs
// anywhere, for the fold's byte-identical picture frame.
if (new URLSearchParams(location.search).get("plain") === "0") setPlainImages(true);
const nativeReadout = byId<HTMLDivElement>("native-readout");
const engineReadout = byId<HTMLDivElement>("engine-readout");
const showAllList = byId<HTMLUListElement>("show-all-list");
const showAllButton = byId<HTMLButtonElement>("show-all-button");
let showAllOpen = false;

let engine: ReturnType<typeof createProtoCarousel> | null = null;
let today: ReturnType<typeof createCarousel> | null = null;

const renderShowAll = (count: number): void => {
  // The disclosure: the list exists only while it is open (the plan's one
  // labelled list, rendered on demand), so find-in-page is not answered by a
  // 10,000-link document that nobody asked for.
  showAllList.replaceChildren();
  showAllList.hidden = !showAllOpen;
  showAllButton.textContent = showAllOpen ? "Hide the list" : `Show all ${String(count)} items`;
  if (!showAllOpen) return;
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

const mount = async (): Promise<void> => {
  // The image size decides the records, so it is read before they are built.
  setLargeImages(largeInput.checked);
  const count = Number(countSelect.value);
  const photoSize = photosSelect.value as "" | "1600" | "3000";
  const loop = loopInput.checked;
  const rtl = rtlInput.checked;
  for (const host of [nativeHost, engineHost]) {
    host.replaceChildren();
    host.style.direction = rtl ? "rtl" : "ltr";
  }
  const all = noNative ? [] : photoSize ? await photoRecords(count, photoSize) : records(count);
  today?.destroy();
  engine?.destroy();
  engineHost.style.background = "#e8def8";
  if (noNative) {
    nativeHost.hidden = true;
    nativeReadout.textContent = "native carousel off for this page (native=0)";
  } else {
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
  }
  engine = createProtoCarousel({
    recordCount: count,
    slides: photoSize && !noNative ? all : undefined,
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

for (const control of [countSelect, loopInput, rtlInput, largeInput, photosSelect, landingSelect, omegaSelect]) {
  control.addEventListener("change", mount);
}
byId<HTMLButtonElement>("next").addEventListener("click", () => engine?.next());
showAllButton.addEventListener("click", () => {
  showAllOpen = !showAllOpen;
  renderShowAll(Number(countSelect.value));
});
byId<HTMLButtonElement>("prev").addEventListener("click", () => engine?.prev());

// ── Photographs: seeded noisy JPEGs generated in the page (the browser is the
// only JPEG encoder here), posted to the server and loaded back over HTTP, so
// a fling can be read cache cold under an emulated network.
const photoRecords = async (count: number, size: "1600" | "3000"): Promise<Array<{ title: string; image: string; alt: string }>> => {
  const [width, height] = size === "1600" ? [1600, 1067] : [3000, 2000];
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d")!;
  const made: Array<{ title: string; image: string; alt: string }> = [];
  const random = (seed: number) => () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  for (let index = 0; index < Math.min(count, 24); index += 1) {
    const next = random(index * 977 + Number(size));
    const image = context.createImageData(width, height);
    for (let at = 0; at < image.data.length; at += 4) {
      image.data[at] = Math.floor(next() * 255);
      image.data[at + 1] = Math.floor(next() * 255);
      image.data[at + 2] = Math.floor(next() * 255);
      image.data[at + 3] = 255;
    }
    context.putImageData(image, 0, 0);
    context.fillStyle = "#000";
    context.font = "120px sans-serif";
    context.fillText(String(index + 1), width / 2 - 40, height / 2);
    const blob = await new Promise<Blob>((resolve) => canvas.toBlob((value) => resolve(value!), "image/jpeg", 0.85));
    const key = `photo-${size}-${String(index)}`;
    await fetch(`/photo?key=${key}`, { method: "POST", body: blob });
    made.push({ title: `Photo ${String(index + 1)}`, image: `/img/photo/${key}.jpg`, alt: `Photo ${String(index + 1)}` });
  }
  return made;
};
(window as unknown as { photoRecords: typeof photoRecords }).photoRecords = photoRecords;

// ── Gestures: the picker's scroll field inside a bottom sheet and a dialog,
// and a pointer that never ends. The owner's page; the cases live in day23.ts.
const selections: Array<{ where: string; value: number; final: boolean }> = [];
(window as unknown as { fieldSelections: typeof selections }).fieldSelections = selections;
const gestures = document.createElement("section");
gestures.id = "gestures";
gestures.style.cssText = "margin-top:24px";
gestures.innerHTML = `
  <h2>Gestures: the picker's scroll in a sheet and a dialog</h2>
  <p style="margin:0 0 8px;color:#49454f">A wheel over the hour column moves the column, not the sheet; a wheel on the sheet's header, its buttons or its body moves the sheet; the page still scrolls. Press the column, never lift, then press it again: the second press takes it and the first is dead.</p>
  <div id="sheet" style="position:relative;height:260px;overflow:auto;border-radius:20px;background:#f1ecf7;touch-action:pan-y">
    <div id="sheet-handle" style="height:24px;line-height:24px;text-align:center;color:#79747e">━</div>
    <header id="sheet-header" style="padding:8px 16px;font-weight:600">Bottom sheet</header>
    <div id="sheet-fill" style="height:160px"></div>
    <div id="sheet-field" style="display:flex;justify-content:center"></div>
    <div id="sheet-buttons" style="padding:16px;display:flex;justify-content:flex-end"><button type="button" id="sheet-done" style="height:40px;padding:0 24px">Done</button></div>
    <div id="sheet-fill2" style="height:260px"></div>
  </div>
  <div id="dialog" style="position:relative;margin-top:16px;height:240px;overflow:auto;border-radius:28px;background:#fff;box-shadow:0 2px 8px #0002;touch-action:pan-y">
    <header style="padding:16px 24px;font-weight:600">Dialog</header>
    <div id="dialog-fill" style="height:120px"></div>
    <div id="dialog-field" style="display:flex;justify-content:center"></div>
    <div style="padding:16px;display:flex;justify-content:flex-end"><button type="button" id="dialog-close" style="height:40px;padding:0 24px">Close</button></div>
    <div id="dialog-fill2" style="height:220px"></div>
  </div>`;
document.body.append(gestures);
const field = (where: string, host: HTMLElement) => {
  const created = createScrollField({
    prefix: "mtrl", unit: "hour", label: "Hour",
    values: Array.from({ length: 24 }, (_, index) => index),
    value: 9,
    text: (value: number) => String(value).padStart(2, "0"),
    allowed: () => true,
    onSelect: (value, final) => selections.push({ where, value, final }),
  });
  host.append(created.element);
  return created;
};
const sheetField = field("sheet", byId<HTMLDivElement>("sheet-field"));
const dialogField = field("dialog", byId<HTMLDivElement>("dialog-field"));
const sheet = byId<HTMLDivElement>("sheet");
const dialog = byId<HTMLDivElement>("dialog");
(window as unknown as { gestures: unknown }).gestures = {
  sheetField: sheetField.element, dialogField: dialogField.element,
  sheetScroll: () => sheet.scrollTop, dialogScroll: () => dialog.scrollTop,
  pageScroll: () => window.scrollY,
  selections,
};
// The probes set a start index instantly (a stream must begin at rest on a
// slot, not after eight animated steps).
const protoEngine = { goTo: (index: number): void => engine?.goTo(index) };
(window as unknown as { protoEngine: typeof protoEngine }).protoEngine = protoEngine;

const commit = (window as unknown as { __COMMIT__?: string }).__COMMIT__ ?? "unknown";
const stamp = document.createElement("div");
stamp.style.cssText = "margin-top:12px;font:12px ui-monospace,monospace;color:#49454f";
stamp.textContent = `commit ${commit}`;
document.body.append(stamp);
mount();
