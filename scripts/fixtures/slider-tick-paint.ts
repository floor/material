import type { Page } from "playwright";

/** Map the SVG subpaths onto the rendered track, even when clipped by a tick window. */
export async function sliderTickCenters(page: Page, vertical: boolean): Promise<number[]> {
  return page.evaluate(vertical => {
    const root = document.querySelector("m-slider")!.shadowRoot!;
    const path = root.querySelector<SVGPathElement>(".mtrl-slider__ticks path");
    const matrix = path?.getScreenCTM();
    if (!path || !matrix) return [];
    const visual = root.querySelector(".mtrl-slider__visual")!.getBoundingClientRect();
    const origin = vertical ? visual.y : visual.x;
    return Array.from(path.getAttribute("d")?.matchAll(/M(-?[\d.]+) (-?[\d.]+)h0/g) ?? [], ([, x, y]) => {
      const point = new DOMPoint(Number(x), Number(y)).matrixTransform(matrix);
      return (vertical ? point.y : point.x) - origin;
    }).sort((a, b) => a - b);
  }, vertical);
}

/** Color the tick strokes for sampling, keeping their clips and masks in place. */
export async function paintedSliderTicks(page: Page, centers: number[], vertical: boolean): Promise<string[]> {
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
  return page.evaluate(async ({ image, centers, cross, vertical }) => {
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
    return centers.map(center => {
      const x = Math.floor(vertical ? cross : center);
      const y = Math.floor(vertical ? center : cross);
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
  }, { image: png.toString("base64"), centers, cross: (vertical ? box.width : box.height) / 2, vertical });
}
