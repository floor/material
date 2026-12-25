// Converted from scripts/check-side-sheet-headline.ts
import assert from "node:assert/strict";
import type { SideSheetComponent, SideSheetConfig } from "../src/components/side-sheet/types";
import type { Engine } from "../scripts/conformance/measure";
import { createSpecHarness } from "./harness";
import { engines, test } from "./fixtures";

type Fixture = {
  mtrl: { createSideSheet(config: SideSheetConfig): SideSheetComponent };
  measuredSheet?: SideSheetComponent;
};

engines("chromium");

test("side sheet headline", async ({ launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const failures: string[] = [];
  const harness = await createSpecHarness({ component: "side-sheet", engine }, await launchBrowser());
  const { page } = harness;
  try {
    for (const mode of ["light", "dark"] as const) {
      for (const variant of ["standard", "modal"] as const) {
        await page.evaluate(({ mode, variant }) => {
          document.documentElement.dataset.themeMode = mode;
          const fixture = window as unknown as Fixture;
          fixture.measuredSheet?.destroy();
          fixture.measuredSheet = fixture.mtrl.createSideSheet({ variant, title: "Filters" });
          fixture.measuredSheet.open();
        }, { mode, variant });
        const { actual, expected } = await page.locator(".mtrl-side-sheet__title").evaluate(title => {
          const swatch = document.createElement("span");
          swatch.style.color = "var(--mtrl-sys-color-on-surface-variant)";
          document.body.append(swatch);
          const expected = getComputedStyle(swatch).color;
          swatch.remove();
          return { actual: getComputedStyle(title).color, expected };
        });
        if (actual !== expected) failures.push(`${mode} ${variant} headline measured ${actual}, expected ${expected}`);
      }
    }
  } finally {
    await harness.close();
  }
  assert.equal(failures.length, 0, failures.join("\n"));
  console.log(`Standard and modal side sheet headline colours passed in ${engine}.`);
});
