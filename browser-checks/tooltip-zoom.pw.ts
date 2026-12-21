// Converted from scripts/check-tooltip-zoom.ts
import assert from "node:assert/strict";
import { DEFAULT_OFFSET, type TooltipComponent, type TooltipConfig } from "../src/components/tooltip/types";
import type { Engine } from "../scripts/conformance/measure";
import { createSpecHarness } from "./harness";
import { engines, test } from "./fixtures";

type Fixture = {
  mtrl: { createTooltip(config: TooltipConfig): TooltipComponent };
  measuredTooltip?: TooltipComponent;
};

engines("chromium", "webkit");

test("tooltip zoom", async ({ launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const failures: string[] = [];
  let count = 0;
  const harness = await createSpecHarness({ component: "tooltip", engine }, await launchBrowser());
  const { page } = harness;
  try {
    await page.addStyleTag({ content: ".mtrl-tooltip { transition: none; }" });
    for (const layer of [undefined, "top"] as const) {
      await page.evaluate(layer => {
        const fixture = window as unknown as Fixture;
        fixture.measuredTooltip?.destroy();
        const container = document.createElement("div");
        container.id = "zoom-container";
        container.style.cssText = "position:fixed;left:190px;top:120px;padding:24px;zoom:0.75";
        const anchor = document.createElement("button");
        anchor.id = "zoom-anchor";
        anchor.textContent = "Details";
        anchor.style.cssText = "width:80px;height:36px";
        container.append(anchor);
        document.querySelector("#mount")!.replaceChildren(container);
        fixture.measuredTooltip = fixture.mtrl.createTooltip({ target: anchor, text: "More details", position: "top", layer });
        fixture.measuredTooltip.show(true);
      }, layer);
      // Returning to 1 also checks that a previous placement leaves no zoom behind.
      for (const scale of [0.75, 1.25, 2, 1]) {
        for (const position of ["top", "bottom"] as const) {
          const read = await page.evaluate(({ scale, position }) => {
            const container = document.querySelector<HTMLElement>("#zoom-container")!;
            const anchor = document.querySelector("#zoom-anchor")!;
            const tip = (window as unknown as Fixture).measuredTooltip!;
            if (Number(container.style.zoom) !== scale || tip.getPosition() !== position) {
              container.style.zoom = String(scale);
              tip.setPosition(position);
            }
            const target = anchor.getBoundingClientRect();
            const surface = tip.element.getBoundingClientRect();
            const gap = position === "top" ? target.top - surface.bottom : surface.top - target.bottom;
            const centre = (surface.left + surface.right - target.left - target.right) / 2;
            const surfaceScale = surface.width / parseFloat(getComputedStyle(tip.element).width);
            return { gap, centre, surfaceScale, parentIsBody: tip.element.parentElement === document.body };
          }, { scale, position });
          const expected = DEFAULT_OFFSET * scale;
          const name = `${layer ?? "body"} ${scale}× ${position}`;
          console.log(`${engine} ${name}: gap ${read.gap.toFixed(2)} px, centre delta ${read.centre.toFixed(2)} px, surface zoom ${read.surfaceScale.toFixed(2)}`);
          count++;
          if (Math.abs(read.gap - expected) > 0.1 || Math.abs(read.centre) > 0.1 ||
              Math.abs(read.surfaceScale - scale) > 0.01 || read.parentIsBody !== (layer === undefined)) {
            failures.push(`${name}: expected a centred ${scale}× surface at a ${expected} px gap`);
          }
        }
      }
    }
  } finally {
    await harness.close();
  }
  assert.equal(failures.length, 0, failures.join("\n"));
  console.log(`Tooltip zoom placement passed in ${engine} (${count} cases).`);
});
