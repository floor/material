// Converted from scripts/check-toolbar-vibrant-selected-button.ts
import assert from "node:assert/strict";
import type { ToolbarConfig, ToolbarComponent } from "../src/components/toolbar/types";
import type { Engine } from "../scripts/conformance/measure";
import { createSpecHarness } from "./harness";
import { engines, test } from "./fixtures";

type Fixture = {
  mtrl: { createToolbar(config: ToolbarConfig): ToolbarComponent };
  measuredToolbar?: ToolbarComponent;
};

const cases = [
  { variant: "floating", color: "vibrant", button: "tonal", expected: ["on-surface", "surface-container"] },
  { variant: "floating", color: "standard", button: "tonal", expected: ["on-secondary-container", "secondary-container"] },
  { variant: "docked", color: "vibrant", button: "tonal", expected: ["on-secondary", "secondary"] },
  { variant: "floating", color: "vibrant", button: "filled", expected: ["on-primary", "primary"] },
] as const;

engines("chromium", "webkit");

test("toolbar vibrant selected button", async ({ launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const failures: string[] = [];
  const harness = await createSpecHarness({ component: "toolbar", engine }, await launchBrowser());
  const { page } = harness;

  try {
    for (const mode of ["light", "dark"] as const) {
      for (const { variant, color, button, expected } of cases) {
        const reading = await page.evaluate(({ mode, variant, color, button, expected }) => {
          document.documentElement.dataset.themeMode = mode;
          const fixture = window as unknown as Fixture;
          fixture.measuredToolbar?.destroy();
          fixture.measuredToolbar = fixture.mtrl.createToolbar({
            variant, color,
            items: [{ text: "Edit", variant: button, toggle: true, selected: true }],
          });
          document.querySelector("#mount")!.replaceChildren(fixture.measuredToolbar.element);
          const item = fixture.measuredToolbar.element.querySelector(".mtrl-button")!;
          const label = item.querySelector(".mtrl-button__text")!;
          const probe = document.createElement("span");
          document.body.append(probe);
          const role = (name: string) => {
            probe.style.color = `var(--mtrl-sys-color-${name})`;
            return getComputedStyle(probe).color;
          };
          const target = expected.map(role);
          probe.remove();
          return {
            foreground: getComputedStyle(label).color,
            background: getComputedStyle(item).backgroundColor,
            selected: item.getAttribute("aria-pressed") === "true",
            target,
          };
        }, { mode, variant, color, button, expected });
        const pass = reading.selected && reading.foreground === reading.target[0] && reading.background === reading.target[1];
        const line = `${engine} ${mode} ${variant} ${color} ${button}: ${pass ? "PASS" : "FAIL"} | selected=${reading.selected} | ${reading.foreground} on ${reading.background}, expected ${expected[0]} ${reading.target[0]} on ${expected[1]} ${reading.target[1]}`;
        console.log(line);
        if (!pass) failures.push(line);
      }
    }
  } finally {
    await harness.close();
  }

  assert.equal(failures.length, 0, "Toolbar selected button colour failures");
  console.log(`Vibrant floating toolbar selected button colours passed in ${engine}.`);
});
