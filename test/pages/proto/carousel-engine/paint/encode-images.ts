// test/pages/proto/carousel-engine/paint/encode-images.ts
//
// The probe's deterministic photo-like JPEGs, generated with the browser's own
// encoder (PIL is not on the runner): sky, hills and grain, with two identity
// bands carrying the slide's colour, sized toward the cold-load bytes the probe
// wants (small ~300 KB at 1600x1067, large ~1.5 MB at 3000x2000).
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";

const levels = [36, 94, 152, 210];
const root = resolve(import.meta.dir, "assets");
for (const folder of ["small", "large", "tiny"]) await mkdir(resolve(root, folder), { recursive: true });

const browser = await chromium.launch();
const page = await browser.newPage();
await page.goto("about:blank");

const encode = (width: number, height: number, index: number, desired: number) =>
  page.evaluate(async ({ width, height, index, desired, levels }) => {
    let seed = 179700 + index;
    const random = () => {
      seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d")!;
    const sky = context.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, "rgb(70,112,167)");
    sky.addColorStop(1, "rgb(195,213,218)");
    context.fillStyle = sky;
    context.fillRect(0, 0, width, height);
    for (let layer = 0; layer < 5; layer += 1) {
      const phase = random() * 5;
      context.beginPath();
      context.moveTo(0, height);
      for (let x = 0; x <= width + 31; x += 30) {
        const h = 0.41 + layer * 0.105 + Math.sin((x / width) * Math.PI * (2 + layer) + phase) * 0.055 +
          Math.sin((x / width) * 31 + phase) * 0.023 + (random() - 0.5) * 0.036;
        context.lineTo(x, height * h);
      }
      context.lineTo(width, height);
      context.closePath();
      context.fillStyle = `rgb(${84 - layer * 8},${106 - layer * 4},${126 - layer * 13})`;
      context.fill();
    }
    for (let at = 0; at < 320; at += 1) {
      const x = random() * width;
      const y = random() * height;
      if (y < height * 0.15 || y > height * 0.77) {
        const length = 4 + random() * 52;
        const tone = 36 + random() * 94;
        context.strokeStyle = `rgb(${tone + 12},${tone + 9},${tone})`;
        context.lineWidth = 2;
        context.beginPath();
        context.moveTo(x, y);
        context.lineTo(x + length, y - length / 3);
        context.stroke();
      }
    }
    const grain = context.getImageData(0, 0, width, height);
    for (let at = 0; at < grain.data.length; at += 4) {
      const tone = 52 + (random() * 150);
      grain.data[at] = Math.min(255, grain.data[at]! * 0.5 + tone * 0.5);
      grain.data[at + 1] = Math.min(255, grain.data[at + 1]! * 0.5 + tone * 0.5);
      grain.data[at + 2] = Math.min(255, grain.data[at + 2]! * 0.5 + tone * 0.5);
    }
    context.putImageData(grain, 0, 0);
    context.fillStyle = `rgb(${levels[Math.floor(index / 16)]},${levels[Math.floor(index / 4) % 4]},${levels[index % 4]})`;
    context.fillRect(0, Math.round(0.24 * height), width, Math.round(0.2 * height));
    context.fillRect(0, Math.round(0.55 * height), width, Math.round(0.21 * height));
    const make = (quality: number): Promise<Blob> => new Promise((done) => canvas.toBlob((blob) => done(blob!), "image/jpeg", quality));
    let best = 1 << 30;
    let chosen = 80;
    let lo = 30;
    let hi = 95;
    while (lo <= hi) {
      const quality = Math.floor((lo + hi) / 2);
      const size = (await make(quality / 100)).size;
      if (Math.abs(size - desired) < Math.abs(best - desired)) { best = size; chosen = quality; }
      if (size < desired) lo = quality + 1; else hi = quality - 1;
    }
    const blob = await make(chosen / 100);
    const buffer = new Uint8Array(await blob.arrayBuffer());
    let binary = "";
    for (const byte of buffer) binary += String.fromCharCode(byte);
    return { base64: btoa(binary), size: blob.size };
  }, { width, height, index, desired, levels });

for (const [name, width, height, desired] of [["small", 1600, 1067, 300_000], ["large", 3000, 2000, 1_500_000]] as const) {
  for (let index = 0; index < 24; index += 1) {
    const { base64, size } = await encode(width, height, index, desired);
    await Bun.write(resolve(root, name, `${String(index)}.jpg`), Buffer.from(base64, "base64"));
    if (name === "small") {
      const tiny = await page.evaluate(async ({ base64 }) => {
        const image = new Image();
        image.src = "data:image/jpeg;base64," + base64;
        await image.decode();
        const canvas = document.createElement("canvas");
        canvas.width = 120;
        canvas.height = 80;
        canvas.getContext("2d")!.drawImage(image, 0, 0, 120, 80);
        return canvas.toDataURL("image/jpeg", 0.78).split(",")[1]!;
      }, { base64 });
      await Bun.write(resolve(root, "tiny", `${String(index)}.jpg`), Buffer.from(tiny, "base64"));
    }
    void size;
  }
}
console.log("paint assets encoded");
await browser.close();
