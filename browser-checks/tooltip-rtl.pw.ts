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

// The caret (arrow) is placed by a physical -start/-end class, so it must be
// derived from the resolved align: in RTL a mirrored start/end anchor puts
// the arrow on the opposite physical end. The arrow's 16px span must still
// overlap the target — with a surface wider than the anchor, after a flip at
// the viewport edge, and on the physical left/right placements (#2155).
test("tooltip caret follows the mirrored anchor and keeps overlapping the target", async ({ launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const harness = await createSpecHarness({ component: "tooltip", engine }, await launchBrowser());
  const { page } = harness;
  try {
    await page.addStyleTag({ content: ".mtrl-tooltip { transition: none; }" });
    const placements = ["top-start", "top-end", "bottom-start", "bottom-end", "left-start", "left-end", "right-start", "right-end"] as const;
    for (const dirCase of DIR_CASES) {
      for (const placement of placements) {
        for (const edge of [false, true]) {
          const read = await page.evaluate(({ dirCase, placement, edge }) => {
            const fixture = window as unknown as Fixture;
            document.documentElement.setAttribute("dir", dirCase.pageDir);
            fixture.rtlTooltip?.destroy();
            const island = document.createElement("div");
            island.style.cssText = `position:fixed;left:240px;top:${edge ? 8 : 200}px`;
            if (dirCase.islandDir) island.setAttribute("dir", dirCase.islandDir);
            const anchor = document.createElement("button");
            anchor.textContent = "Details";
            anchor.style.cssText = "width:80px;height:36px";
            island.append(anchor);
            document.querySelector("#mount")!.replaceChildren(island);
            fixture.rtlTooltip = fixture.mtrl.createTooltip({
              target: anchor,
              text: "Additional context for this action",
              position: placement,
              caret: true,
            });
            fixture.rtlTooltip.show(true);
            const target = anchor.getBoundingClientRect();
            const surface = fixture.rtlTooltip.element.getBoundingClientRect();
            const arrow = fixture.rtlTooltip.element.querySelector(".mtrl-tooltip__arrow");
            const arrowBox = arrow?.getBoundingClientRect();
            return {
              placement,
              computedDir: getComputedStyle(anchor).direction,
              targetLeft: target.left, targetRight: target.right, targetTop: target.top, targetBottom: target.bottom,
              surfaceLeft: surface.left, surfaceRight: surface.right,
              arrowLeft: arrowBox?.left ?? -1, arrowRight: arrowBox?.right ?? -1,
              arrowTop: arrowBox?.top ?? -1, arrowBottom: arrowBox?.bottom ?? -1,
              arrowClass: arrow?.className ?? "",
            };
          }, { dirCase, placement, edge });
          const rtl = read.computedDir === "rtl";
          const vertical = placement.startsWith("top") || placement.startsWith("bottom");
          // Expected suffix: derived from the resolved align, i.e. mirrored in
          // RTL for the vertical sides only.
          const requested = placement.split("-")[1] as "start" | "end";
          const expectedSuffix = vertical
            ? (rtl ? (requested === "start" ? "-end" : "-start") : `-${requested}`)
            : `-${requested}`;
          // At the viewport edge a cross-axis clamp may re-anchor the arrow to
          // the first anchor that still overlaps the target, so the exact
          // suffix is only pinned down when nothing clamps.
          if (vertical || !edge) {
            assert.ok(read.arrowClass.includes(expectedSuffix),
              `${engine} ${dirCase.name} ${placement}${edge ? " (edge)" : ""}: arrow class ${read.arrowClass} should carry ${expectedSuffix} (dir=${read.computedDir})`);
          }
          if (vertical) {
            assert.ok(read.arrowRight > read.targetLeft && read.arrowLeft < read.targetRight,
              `${engine} ${dirCase.name} ${placement}${edge ? " (edge)" : ""}: arrow [${read.arrowLeft.toFixed(1)}..${read.arrowRight.toFixed(1)}] must overlap target [${read.targetLeft.toFixed(1)}..${read.targetRight.toFixed(1)}]`);
          } else {
            assert.ok(read.arrowBottom > read.targetTop && read.arrowTop < read.targetBottom,
              `${engine} ${dirCase.name} ${placement}${edge ? " (edge)" : ""}: arrow [${read.arrowTop.toFixed(1)}..${read.arrowBottom.toFixed(1)}] must overlap target [${read.targetTop.toFixed(1)}..${read.targetBottom.toFixed(1)}]`);
            const gap = placement.startsWith("left") ? read.targetLeft - read.surfaceRight : read.surfaceLeft - read.targetRight;
            assert.ok(gap >= 0 && gap <= 8, `${engine} ${dirCase.name} ${placement}: physical placement moved, gap ${gap.toFixed(1)}px`);
          }
          console.log(`${engine} ${dirCase.name} ${placement}${edge ? " (edge)" : ""} (dir=${read.computedDir}): arrow ${read.arrowClass} overlaps target`);
        }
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
