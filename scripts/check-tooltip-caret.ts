import assert from "node:assert/strict";
import type { TooltipComponent, TooltipConfig } from "../src/components/tooltip/types";
import { createConformanceHarness, fixtureEngine } from "./conformance/measure";

type Fixture = {
  mtrl: { createTooltip(config: TooltipConfig): TooltipComponent };
  measuredTooltip?: TooltipComponent;
};

const engine = fixtureEngine();
const harness = await createConformanceHarness({ component: "tooltip", engine });
const { page } = harness;
const failures: string[] = [];
try {
  page.setDefaultTimeout(6500);
  for (const variant of ["plain", "rich"] as const) {
    for (const layer of ["inline", "top"] as const) {
      for (const caret of [false, true]) {
        await page.evaluate(({ variant, layer, caret }) => {
          const fixture = window as unknown as Fixture;
          fixture.measuredTooltip?.destroy();
          const target = document.createElement("button");
          target.id = "caret-anchor";
          target.style.cssText = "position:fixed;top:260px;left:360px";
          target.textContent = "Anchor";
          document.querySelector("#mount")!.replaceChildren(target);
          fixture.measuredTooltip = fixture.mtrl.createTooltip({
            target, variant, position: "top", text: "Additional context", visible: true,
            layer: layer === "top" ? "top" : undefined,
            ...(caret ? { caret: true } : {}),
          });
        }, { variant, layer, caret });
        await page.waitForFunction(() => getComputedStyle(document.querySelector(".mtrl-tooltip--visible")!).opacity === "1");
        const measured = await page.locator(".mtrl-tooltip--visible").evaluate(tip => {
          const anchor = document.querySelector("#caret-anchor")!.getBoundingClientRect();
          const gap = anchor.top - tip.getBoundingClientRect().bottom;
          const rect = tip.querySelector(".mtrl-tooltip__arrow")?.getBoundingClientRect();
          return { gap, caret: rect ? [rect.width, rect.height] : null, tipGap: rect ? anchor.top - rect.bottom : null };
        });
        const expected = caret ? { gap: 8, caret: [16, 8], tipGap: 0 } : { gap: 4, caret: null, tipGap: null };
        if (JSON.stringify(measured) !== JSON.stringify(expected)) {
          failures.push(`${variant} ${layer} ${caret ? "opt-in" : "default"} measured ${JSON.stringify(measured)}, expected ${JSON.stringify(expected)}`);
        }
      }
    }
  }
} finally {
  await harness.close();
}
assert.equal(failures.length, 0, failures.join("\n"));
console.log(`Tooltip caret and gap passed in ${engine}.`);
