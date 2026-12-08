// scripts/check-select-popup-surface.ts
import assert from "node:assert/strict";
import type { SelectComponent, SelectConfig } from "../src/components/select/types";
import { settle } from "./browser-settle";
import { createConformanceHarness, fixtureEngine } from "./conformance/measure";

type Fixture = {
  mtrl: { createSelect(config: SelectConfig): SelectComponent };
  measuredSelect?: SelectComponent;
};

const engine = fixtureEngine();
const harness = await createConformanceHarness({ component: "select", engine });
const { page } = harness;
const failures: string[] = [];
try {
  for (const mode of ["light", "dark"] as const) {
    for (const variant of ["filled", "outlined"] as const) {
      for (const layer of [undefined, "top"] as const) {
        for (const expressive of [false, true]) {
          await page.evaluate(({ mode, variant, layer, expressive }) => {
            document.documentElement.dataset.themeMode = mode;
            const fixture = window as unknown as Fixture;
            fixture.measuredSelect?.destroy();
            fixture.measuredSelect = fixture.mtrl.createSelect({
              label: "Colour",
              options: [{ id: "red", text: "Red" }, { id: "blue", text: "Blue" }],
              variant,
              layer,
              ...(expressive ? { popupSurface: "expressive" } : {}),
            });
            document.querySelector("#mount")!.replaceChildren(fixture.measuredSelect.element);
            fixture.measuredSelect.open();
          }, { mode, variant, layer, expressive });
          const popup = page.locator(".mtrl-select__menu");
          await popup.waitFor({ state: "visible" });
          await settle(page, { target: ".mtrl-select__menu" });
          const { actual, expected, radius } = await popup.evaluate((menu, expressive) => {
            const probe = document.createElement("span");
            probe.style.color = `var(--mtrl-sys-color-surface-container${expressive ? "-low" : ""})`;
            menu.append(probe);
            const expected = getComputedStyle(probe).color;
            probe.remove();
            const style = getComputedStyle(menu);
            return { actual: style.backgroundColor, expected, radius: style.borderTopLeftRadius };
          }, expressive);
          const name = `${mode} ${variant} ${layer ?? "inline"} ${expressive ? "expressive" : "default"}`;
          if (actual !== expected || radius !== (expressive ? "16px" : "4px")) {
            failures.push(`${name}: measured ${actual} / ${radius}; expected ${expected} / ${expressive ? 16 : 4}px`);
          }
        }
      }
    }
  }
} finally {
  await harness.close();
}
assert.deepEqual(failures, [], "Select popup surfaces");
console.log(`Select popup surfaces passed in ${engine}.`);
