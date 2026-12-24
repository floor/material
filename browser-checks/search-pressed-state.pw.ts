// Converted from scripts/check-search-pressed-state.ts
import assert from "node:assert/strict";
import type { SearchComponent, SearchConfig } from "../src/components/search/types";
import { settle } from "../scripts/browser-settle";
import type { Engine } from "../scripts/conformance/measure";
import { createSpecHarness } from "./harness";
import { engines, test } from "./fixtures";

type Fixture = {
  mtrl: { createSearch(config: SearchConfig): SearchComponent };
  measuredSearch?: SearchComponent;
};

engines("chromium", "webkit");

test("search pressed state", async ({ launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const failures: string[] = [];
  const harness = await createSpecHarness({ component: "search", engine }, await launchBrowser());
  const { page } = harness;

  try {
    for (const mode of ["light", "dark"] as const) {
      for (const variant of ["contained", "divided"] as const) {
        for (const viewMode of ["docked", "fullscreen"] as const) {
          await page.evaluate(({ mode, variant, viewMode }) => {
            document.documentElement.dataset.themeMode = mode;
            const fixture = window as unknown as Fixture;
            fixture.measuredSearch?.destroy();
            fixture.measuredSearch = fixture.mtrl.createSearch({
              placeholder: "Search files",
              variant,
              viewMode,
              collapseOnBlur: false,
              suggestions: ["Projects", "Recent files"],
            });
            document.querySelector("#mount")!.replaceChildren(fixture.measuredSearch.element);
            fixture.measuredSearch.expand();
          }, { mode, variant, viewMode });
          const option = page.getByRole("option", { name: "Recent files" });
          await option.hover();
          const read = () => option.evaluate(item => ({
            active: item.matches(":active"),
            paint: getComputedStyle(item).backgroundColor,
            selected: item.getAttribute("aria-selected"),
          }));
          const hover = await settle(page, { read });
          await page.mouse.down();
          const pressed = await settle(page, { read });
          await page.mouse.up();
          const expected = await page.evaluate(() => {
            const probe = document.createElement("span");
            document.body.append(probe);
            const paint = (opacity: number) => {
              probe.style.backgroundColor = `color-mix(in srgb, var(--mtrl-sys-color-on-surface) ${opacity}%, transparent)`;
              return getComputedStyle(probe).backgroundColor;
            };
            const result = { hover: paint(8), pressed: paint(10) };
            probe.remove();
            return result;
          });
          const pass = hover?.paint === expected.hover && pressed?.active && pressed.selected !== "true" && pressed.paint === expected.pressed;
          const reading = `${engine} ${mode} ${variant} ${viewMode}: ${pass ? "PASS" : "FAIL"} | hover ${hover?.paint}, expected ${expected.hover} | active=${pressed?.active}, selected=${pressed?.selected}, pressed ${pressed?.paint}, expected on-surface at 0.10 (${expected.pressed})`;
          console.log(reading);
          if (!pass) failures.push(reading);
        }
      }
    }
  } finally {
    await harness.close();
  }

  assert.deepEqual(failures, [], "Search suggestion pressed layers");
  console.log(`Search suggestion pressed layers passed in ${engine}.`);
});
