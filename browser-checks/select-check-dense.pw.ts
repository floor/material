// Converted from scripts/check-select-check-dense.ts
//
// The select's leading check and its menu density, in one engine.
// LTR, then CSS-inherited RTL (direction on the mount, not a dir attribute).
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

type Reading = {
  heights: number[];
  pitch: number;
  mark: { width: number; height: number; leading: boolean; painted: boolean; idle: boolean };
  labelsAligned: boolean;
  selected: string;
  expected: string;
  trailing: string;
};

const expectHeight = (density: number): number => 48 - 4 * Math.abs(density);

engines("chromium", "firefox", "webkit");

test("select check and menu density", async ({ launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const failures: string[] = [];
  const harness = await createSpecHarness({ component: "select", engine }, await launchBrowser());
  const { page } = harness;

  try {
    for (const dir of ["ltr", "rtl"] as const) {
      for (const variant of ["vertical", "baseline"] as const) {
        for (const density of [0, -1, -2, -3] as const) {
          await page.evaluate(({ dir, variant, density }) => {
            document.documentElement.removeAttribute("dir");
            const mount = document.querySelector("#mount") as HTMLElement;
            mount.style.direction = dir;
            const fixture = window as unknown as Fixture;
            fixture.measuredSelect?.destroy();
            fixture.measuredSelect = fixture.mtrl.createSelect({
              label: "Fruit",
              options: [
                { id: "apple", text: "Apple" },
                { id: "pear", text: "Pear" },
              ],
              value: "apple",
              menuDensity: density,
              ...(variant === "baseline" ? { menu: { variant: "baseline" } } : {}),
            });
            mount.replaceChildren(fixture.measuredSelect.element);
            fixture.measuredSelect.open();
          }, { dir, variant, density });
          const popup = page.locator(".mtrl-select__menu");
          await popup.waitFor({ state: "visible" });
          await settle(page, { target: ".mtrl-select__menu" });
          const role = variant === "baseline" ? "surface-container-highest" : "tertiary-container";
          const reading = await page.evaluate((role): Reading => {
            const menu = document.querySelector(".mtrl-select__menu") as HTMLElement;
            const items = Array.from(menu.querySelectorAll<HTMLElement>(":scope > .mtrl-menu__list > .mtrl-menu__item"));
            const selected = items.find((item) => item.classList.contains("mtrl-menu__item--selected")) ?? items[0];
            const probe = document.createElement("span");
            probe.style.color = `var(--mtrl-sys-color-${role})`;
            selected.append(probe);
            const expected = getComputedStyle(probe).color;
            probe.remove();
            const start = (box: DOMRect, rtl: boolean) => (rtl ? box.right : box.left);
            const labels = items.map((item) => item.querySelector(".mtrl-menu__item-text")!.getBoundingClientRect());
            const rtl = getComputedStyle(menu).direction === "rtl";
            const labelStarts = labels.map((box) => start(box, rtl));
            const mark = selected.querySelector(".mtrl-menu__item-check") as HTMLElement;
            const idle = items.find((item) => item !== selected)?.querySelector(".mtrl-menu__item-check") as HTMLElement;
            const markBox = mark.getBoundingClientRect();
            const labelBox = selected.querySelector(".mtrl-menu__item-text")!.getBoundingClientRect();
            const leading = rtl ? markBox.right > labelBox.right + 8 : markBox.left < labelBox.left - 8;
            const paint = (node: HTMLElement) => {
              const color = getComputedStyle(node).backgroundColor;
              return color !== "transparent" && color !== "rgba(0, 0, 0, 0)";
            };
            return {
              heights: items.map((item) => Math.round(item.getBoundingClientRect().height)),
              pitch: Math.round(items[1].getBoundingClientRect().top - items[0].getBoundingClientRect().top),
              mark: {
                width: Math.round(markBox.width),
                height: Math.round(markBox.height),
                leading,
                painted: paint(mark),
                idle: !paint(idle),
              },
              labelsAligned: Math.abs(labelStarts[0] - labelStarts[1]) <= 1,
              selected: getComputedStyle(selected).backgroundColor,
              expected,
              trailing: getComputedStyle(selected, "::after").content,
            };
          }, role);
          const height = expectHeight(density);
          const box = variant === "baseline" ? 24 : 20;
          const trailingHidden = reading.trailing === "none" || reading.trailing === "normal";
          const pitch = height + (variant === "vertical" ? 2 : 0);
          const pass = reading.heights.every((row) => row === height)
            && reading.pitch === pitch
            && reading.mark.width === box
            && reading.mark.height === box
            && reading.mark.leading
            && reading.mark.painted
            && reading.mark.idle
            && reading.labelsAligned
            && reading.selected === reading.expected
            && trailingHidden;
          const name = `${engine} ${dir} ${variant} density ${density}`;
          if (!pass) {
            failures.push(`${name}: heights ${reading.heights.join(",")} want ${height}; pitch ${reading.pitch} want ${pitch}; mark ${reading.mark.width}x${reading.mark.height} want ${box}; leading ${reading.mark.leading}; painted ${reading.mark.painted}; idle ${reading.mark.idle}; labels ${reading.labelsAligned}; colour ${reading.selected} want ${reading.expected}; trailing ${reading.trailing}`);
          }
        }
      }
    }
  } finally {
    await harness.close();
  }

  assert.deepEqual(failures, [], "Select check and menu density");
  console.log(`Select check and menu density passed in ${engine}.`);
});
