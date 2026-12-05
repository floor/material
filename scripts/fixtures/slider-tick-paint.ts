import type { Page } from "playwright";

/** Color the tick strokes for sampling, keeping their clips and masks in place. */
export async function paintedSliderTicks(page: Page, centers: number[]): Promise<string[]> {
  const visual = page.locator("m-slider").locator(".mtrl-slider__visual");
  await visual.evaluate(node => {
    const style = document.createElement("style");
    style.textContent = `
      .mtrl-slider__ticks path { stroke: magenta !important; }
      .mtrl-slider__ticks--active path { stroke: cyan !important; }
      .mtrl-slider__handle { visibility: hidden !important; }
    `;
    node.getRootNode().appendChild(style);
  });
  const box = await visual.boundingBox();
  if (!box) throw new Error("Slider visual is missing");
  const png = await visual.screenshot({ scale: "css", animations: "disabled" });
  return page.evaluate(async ({ image, centers, height }) => {
    const img = new Image();
    img.src = `data:image/png;base64,${image}`;
    await img.decode();
    const canvas = document.createElement("canvas");
    canvas.width = img.width;
    canvas.height = img.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(img, 0, 0);
    const pixels = context.getImageData(0, 0, img.width, img.height).data;
    // Search the central pixels of each 4px stroke to allow for antialiasing.
    const y = Math.floor(height / 2);
    return centers.map(center => {
      const x = Math.floor(center);
      let active = false;
      let inactive = false;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          const index = ((y + dy) * img.width + x + dx) * 4;
          const red = pixels[index]!;
          const green = pixels[index + 1]!;
          const blue = pixels[index + 2]!;
          active ||= red < 65 && green > 220 && blue > 220;
          inactive ||= red > 220 && green < 65 && blue > 220;
        }
      }
      return active ? "active" : inactive ? "inactive" : "hidden";
    });
  }, { image: png.toString("base64"), centers, height: box.height });
}
