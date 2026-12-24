// Converted from scripts/check-select-popup-surface.ts
import assert from "node:assert/strict";
import type { SelectComponent, SelectConfig } from "../src/components/select/types";
import { settle } from "../scripts/browser-settle";
import type { Engine } from "../scripts/conformance/measure";
import { createSpecHarness } from "./harness";
import { engines, test } from "./fixtures";

type Fixture = {
  mtrl: { createSelect(config: SelectConfig): SelectComponent };
  measuredSelect?: SelectComponent;
};

engines("chromium");

test("select popup surface", async ({ launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const failures: string[] = [];
  const harness = await createSpecHarness({ component: "select", engine }, await launchBrowser());
  const { page } = harness;
  try {
    for (const mode of ["light", "dark"] as const) {
      for (const variant of ["filled", "outlined"] as const) {
        for (const layer of [undefined, "top"] as const) {
          for (const surface of ["default", "baseline"] as const) {
            const baseline = surface === "baseline";
            await page.evaluate(({ mode, variant, layer, baseline }) => {
              document.documentElement.dataset.themeMode = mode;
              const fixture = window as unknown as Fixture;
              fixture.measuredSelect?.destroy();
              fixture.measuredSelect = fixture.mtrl.createSelect({
                label: "Colour",
                options: [{ id: "red", text: "Red" }, { id: "blue", text: "Blue" }],
                variant,
                layer,
                ...(baseline ? { popupSurface: "baseline" } : {}),
              });
              document.querySelector("#mount")!.replaceChildren(fixture.measuredSelect.element);
              fixture.measuredSelect.open();
            }, { mode, variant, layer, baseline });
            const popup = page.locator(".mtrl-select__menu");
            await popup.waitFor({ state: "visible" });
            await settle(page, { target: ".mtrl-select__menu" });
            const { actual, expected, radius } = await popup.evaluate((menu, baseline) => {
              const probe = document.createElement("span");
              probe.style.color = `var(--mtrl-sys-color-surface-container${baseline ? "" : "-low"})`;
              menu.append(probe);
              const expected = getComputedStyle(probe).color;
              probe.remove();
              const style = getComputedStyle(menu);
              return { actual: style.backgroundColor, expected, radius: style.borderTopLeftRadius };
            }, baseline);
            const name = `${mode} ${variant} ${layer ?? "inline"} ${surface}`;
            if (actual !== expected || radius !== (baseline ? "4px" : "16px")) {
              failures.push(`${name}: measured ${actual} / ${radius}; expected ${expected} / ${baseline ? 4 : 16}px`);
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
});
