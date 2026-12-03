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
        const result = await option.evaluate((item, role) => {
          const probe = document.createElement("span");
          probe.style.color = `var(--mtrl-sys-color-${role})`;
          item.append(probe);
          const expected = getComputedStyle(probe).color;
          probe.remove();
          const layer = getComputedStyle(item, "::before");
          return {
            active: item.matches(":active"),
            generated: layer.content !== "none",
            color: layer.backgroundColor,
            opacity: Number(layer.opacity),
            expected,
          };
        }, role);
        await page.mouse.up();
        const name = `${engine} ${mode} ${variant} ${style} unselected option`;
        const pass = result.active && result.generated && result.opacity === 0.1 && result.color === result.expected;
        const reading = `${name}: ${pass ? "PASS" : "FAIL"} | active=${result.active}, layer=${result.generated} | ${result.color} at ${result.opacity.toFixed(2)}, expected ${role} ${result.expected} at 0.10`;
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
