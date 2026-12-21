// Converted from scripts/check-select-pressed-state.ts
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

// The ripple is the pressed state layer of an option, as on every menu item:
// one wave in the item's own label role at 0.10. The item's flat layer stays
// at the hover level under it, so the press is not painted twice.
engines("chromium", "webkit");

test("select pressed state", async ({ launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const failures: string[] = [];
  const harness = await createSpecHarness({ component: "select", engine }, await launchBrowser());
  const { page } = harness;

  try {
    for (const mode of ["light", "dark"] as const) {
      for (const variant of ["filled", "outlined"] as const) {
        for (const [style, role] of [
          ["baseline", "on-surface"],
          ["standard", "on-surface"],
          ["vibrant", "on-tertiary-container"],
        ] as const) {
          await page.evaluate(({ mode, variant, style }) => {
            document.documentElement.dataset.themeMode = mode;
            const fixture = window as unknown as Fixture;
            fixture.measuredSelect?.destroy();
            fixture.measuredSelect = fixture.mtrl.createSelect({
              label: "Fruit",
              variant,
              options: [{ id: "apple", text: "Apple" }, { id: "pear", text: "Pear" }],
              ...(style === "baseline" ? {} : { menu: { variant: "vertical", color: style } }),
            });
            document.querySelector("#mount")!.replaceChildren(fixture.measuredSelect.element);
            fixture.measuredSelect.open();
          }, { mode, variant, style });
          const popup = page.locator(".mtrl-select__menu");
          await popup.waitFor({ state: "visible" });
          await settle(page, { target: ".mtrl-select__menu" });
          const option = popup.getByRole("option", { name: "Pear" });
          const box = await option.boundingBox();
          assert(box, "The unselected option has a hit target");
          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
          await page.mouse.down();
          await settle(page, { target: ".mtrl-select__menu" });
          const result = await option.evaluate((item, role) => {
            const probe = document.createElement("span");
            probe.style.color = `var(--mtrl-sys-color-${role})`;
            item.append(probe);
            const expected = getComputedStyle(probe).color;
            probe.remove();
            const waves = item.querySelectorAll(".mtrl-ripple-wave");
            const wave = waves[0] ? getComputedStyle(waves[0]) : null;
            const root = getComputedStyle(document.documentElement);
            return {
              active: item.matches(":active"),
              waves: waves.length,
              color: wave?.backgroundColor ?? "none",
              opacity: Number(wave?.opacity ?? 0),
              flat: Number(getComputedStyle(item, "::before").opacity),
              hover: Number(root.getPropertyValue("--mtrl-sys-state-hover-state-layer-opacity")),
              expected,
            };
          }, role);
          await page.mouse.up();
          const name = `${engine} ${mode} ${variant} ${style} unselected option`;
          const pass = result.active && result.waves === 1 && result.opacity === 0.1 &&
            result.color === result.expected && result.flat === result.hover;
          const reading = `${name}: ${pass ? "PASS" : "FAIL"} | active=${result.active}, waves=${result.waves} | ` +
            `${result.color} at ${result.opacity.toFixed(2)}, expected ${role} ${result.expected} at 0.10 | flat layer ${result.flat}, hover ${result.hover}`;
          console.log(reading);
          if (!pass) failures.push(reading);
        }
      }
    }
  } finally {
    await harness.close();
  }

  assert.deepEqual(failures, [], "Select option pressed layers");
  console.log(`Select option pressed layers passed in ${engine}.`);
});
