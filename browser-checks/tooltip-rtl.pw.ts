// RTL mirroring of the logical start/end anchors
// (https://m3.material.io/foundations/layout/bidirectionality-rtl, read 2026-12-23):
// on the top and bottom sides, start/end resolve against the target's computed
// direction — in RTL, top-start aligns the surface's right edge to the target's
// right edge and top-end the left edges. The physical left/right placements stay
// physical in every direction. Covers a dir=ltr page, a dir=rtl page and a
// dir=ltr island inside an rtl page, in Chromium, Firefox and WebKit (#2155).
import assert from "node:assert/strict";
import type { TooltipComponent, TooltipConfig } from "../src/components/tooltip/types";
import type { Engine } from "../scripts/conformance/measure";
import { createSpecHarness } from "./harness";
import { engines, test } from "./fixtures";

type Fixture = {
  mtrl: { createTooltip(config: TooltipConfig): TooltipComponent };
  rtlTooltip?: TooltipComponent;
};

engines("chromium", "firefox", "webkit");

type DirCase = { name: string; pageDir: "ltr" | "rtl"; islandDir?: "ltr" | "rtl" };
const DIR_CASES: readonly DirCase[] = [
  { name: "ltr", pageDir: "ltr" },
  { name: "rtl", pageDir: "rtl" },
  { name: "ltr-island-in-rtl", pageDir: "rtl", islandDir: "ltr" },
];

test("tooltip start/end mirror with direction on top and bottom, left/right stay physical", async ({ launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const harness = await createSpecHarness({ component: "tooltip", engine }, await launchBrowser());
  const { page } = harness;
  try {
    await page.addStyleTag({ content: ".mtrl-tooltip { transition: none; }" });
    for (const dirCase of DIR_CASES) {
      for (const placement of ["top-start", "top-end", "bottom-start", "bottom-end", "left", "right"] as const) {
        const read = await page.evaluate(({ dirCase, placement }) => {
          const fixture = window as unknown as Fixture;
          document.documentElement.setAttribute("dir", dirCase.pageDir);
          fixture.rtlTooltip?.destroy();
          const island = document.createElement("div");
          island.style.cssText = "position:fixed;left:240px;top:200px";
          if (dirCase.islandDir) island.setAttribute("dir", dirCase.islandDir);
          const anchor = document.createElement("button");
          anchor.id = "rtl-anchor";
          anchor.textContent = "Details";
          anchor.style.cssText = "width:80px;height:36px";
          island.append(anchor);
          document.querySelector("#mount")!.replaceChildren(island);
          fixture.rtlTooltip = fixture.mtrl.createTooltip({ target: anchor, text: "More details", position: placement });
          fixture.rtlTooltip.show(true);
          const target = anchor.getBoundingClientRect();
          const surface = fixture.rtlTooltip.element.getBoundingClientRect();
          return {
            targetLeft: target.left, targetRight: target.right,
            surfaceLeft: surface.left, surfaceRight: surface.right,
            computedDir: getComputedStyle(anchor).direction,
          };
        }, { dirCase, placement });
        const rtl = read.computedDir === "rtl";
        const near = (a: number, b: number) => Math.abs(a - b) <= 2;
        if (placement === "top-start" || placement === "bottom-start") {
          // start: left edge in LTR, right edge in RTL
          assert.ok(rtl ? near(read.surfaceRight, read.targetRight) : near(read.surfaceLeft, read.targetLeft),
            `${engine} ${dirCase.name} ${placement}: expected ${rtl ? "right" : "left"} edge alignment, got surface [${read.surfaceLeft.toFixed(1)}..${read.surfaceRight.toFixed(1)}] target [${read.targetLeft.toFixed(1)}..${read.targetRight.toFixed(1)}]`);
        } else if (placement === "top-end" || placement === "bottom-end") {
          assert.ok(rtl ? near(read.surfaceLeft, read.targetLeft) : near(read.surfaceRight, read.targetRight),
            `${engine} ${dirCase.name} ${placement}: expected ${rtl ? "left" : "right"} edge alignment, got surface [${read.surfaceLeft.toFixed(1)}..${read.surfaceRight.toFixed(1)}] target [${read.targetLeft.toFixed(1)}..${read.targetRight.toFixed(1)}]`);
        } else {
          // physical side placements never mirror
          const gap = placement === "left" ? read.targetLeft - read.surfaceRight : read.surfaceLeft - read.targetRight;
          assert.ok(gap >= 0 && gap <= 8, `${engine} ${dirCase.name} ${placement}: physical placement moved, gap ${gap.toFixed(1)}px`);
        }
        console.log(`${engine} ${dirCase.name} ${placement} (dir=${read.computedDir}): surface [${read.surfaceLeft.toFixed(1)}..${read.surfaceRight.toFixed(1)}] target [${read.targetLeft.toFixed(1)}..${read.targetRight.toFixed(1)}]`);
      }
    }
  } finally {
    await page.evaluate(() => {
      document.documentElement.setAttribute("dir", "ltr");
      (window as unknown as Fixture).rtlTooltip?.destroy();
    });
    await harness.close();
  }
});
