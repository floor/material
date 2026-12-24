// Converted from scripts/check-tooltip-caret.ts
import assert from "node:assert/strict";
import type { TooltipComponent, TooltipConfig } from "../src/components/tooltip/types";
import type { Engine } from "../scripts/conformance/measure";
import { createSpecHarness } from "./harness";
import { engines, test } from "./fixtures";

type Fixture = {
  mtrl: {
    createTooltip(config: TooltipConfig): TooltipComponent;
    setComponentDefaults(component: "tooltip", config: Partial<TooltipConfig>): void;
  };
  measuredTooltip?: TooltipComponent;
};

engines("chromium", "webkit");

test("tooltip caret", async ({ launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const failures: string[] = [];
  let count = 0;
  const harness = await createSpecHarness({ component: "tooltip", engine, packageEntry: true }, await launchBrowser());
  const { page } = harness;
  try {
    // This check reads geometry and paint. The entrance motion has its own check.
    await page.addStyleTag({ content: ".mtrl-tooltip { transition: none; }" });
    for (const direction of ["ltr", "rtl"] as const) {
      for (const position of ["top", "bottom", "left", "right"] as const) {
        for (const variant of ["plain", "rich"] as const) {
          for (const layer of [undefined, "top"] as const) {
            for (const mode of ["default", "opt-in", "global", "opt-out"] as const) {
              const measured = await page.evaluate(({ direction, position, variant, layer, mode }) => {
                const fixture = window as unknown as Fixture;
                fixture.measuredTooltip?.destroy();
                fixture.mtrl.setComponentDefaults("tooltip", mode === "global" || mode === "opt-out" ? { caret: true } : {});
                document.documentElement.dir = direction;
                document.documentElement.dataset.themeMode = direction === "ltr" ? "light" : "dark";
                const target = document.createElement("button");
                target.style.cssText = "position:fixed;top:260px;left:360px";
                target.textContent = "Anchor";
                document.querySelector("#mount")!.replaceChildren(target);
                const tip = fixture.mtrl.createTooltip({
                  target, variant, position, text: "Additional context", visible: true, layer,
                  ...(mode === "opt-in" ? { caret: true } : mode === "opt-out" ? { caret: false } : {}),
                });
                fixture.measuredTooltip = tip;
                const anchor = target.getBoundingClientRect();
                const gap = (box: DOMRect): number => ({
                  top: anchor.top - box.bottom,
                  bottom: box.top - anchor.bottom,
                  left: anchor.left - box.right,
                  right: box.left - anchor.right,
                })[position];
                const arrow = tip.element.querySelector(".mtrl-tooltip__arrow");
                const box = arrow?.getBoundingClientRect();
                const border = ({
                  top: "borderTopColor", bottom: "borderBottomColor",
                  left: "borderLeftColor", right: "borderRightColor",
                } as const)[position];
                const surfaceColour = getComputedStyle(tip.element).backgroundColor;
                return {
                  surfaceGap: gap(tip.element.getBoundingClientRect()),
                  size: box ? [box.width, box.height] : null,
                  tipGap: box ? gap(box) : null,
                  colour: arrow ? getComputedStyle(arrow)[border] : null,
                  surfaceColour,
                };
              }, { direction, position, variant, layer, mode });
              const caret = mode === "opt-in" || mode === "global";
              const vertical = position === "top" || position === "bottom";
              const expected = {
                surfaceGap: caret ? 8 : 4,
                size: caret ? (vertical ? [16, 8] : [8, 16]) : null,
                tipGap: caret ? 0 : null,
                colour: caret ? measured.surfaceColour : null,
                surfaceColour: measured.surfaceColour,
              };
              count++;
              // Layout rounds scaled font metrics to a fraction of a CSS pixel.
              const close = (actual: number | null, wanted: number | null): boolean =>
                actual === null || wanted === null ? actual === wanted : Math.abs(actual - wanted) <= 0.05;
              if (!close(measured.surfaceGap, expected.surfaceGap) || !close(measured.tipGap, expected.tipGap) ||
                  JSON.stringify(measured.size) !== JSON.stringify(expected.size) || measured.colour !== expected.colour) {
                failures.push(`${direction} ${position} ${variant} ${layer ?? "inline"} ${mode}: measured ${JSON.stringify(measured)}, expected ${JSON.stringify(expected)}`);
              }
            }
          }
        }
      }
    }
  } finally {
    await harness.close();
  }
  assert.equal(failures.length, 0, failures.join("\n"));
  console.log(`Tooltip caret and gap passed in ${engine} (${count} cases).`);
});
