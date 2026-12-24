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

    // Dense menu (`menu: { dense: true }`) must honour `.mtrl-menu--dense .mtrl-menu__item`
    // (32px min-height, 4px 12px / 32px inline-end padding, weight 400) while non-dense keeps
    // the select item's 48px min-height and weight 500 (#2074).
    for (const variant of ["vertical", "baseline"] as const) {
      for (const dense of [false, true] as const) {
        await page.evaluate(({ variant, dense }) => {
          document.documentElement.removeAttribute("dir");
          const mount = document.querySelector("#mount") as HTMLElement;
          mount.style.direction = "ltr";
          const fixture = window as unknown as Fixture;
          fixture.measuredSelect?.destroy();
          const menu: SelectConfig["menu"] = dense
            ? { dense: true, ...(variant === "baseline" ? { variant: "baseline" } : {}) }
            : variant === "baseline" ? { variant: "baseline" } : undefined;
          fixture.measuredSelect = fixture.mtrl.createSelect({
            label: "Fruit",
            options: [
              { id: "apple", text: "Apple", icon: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>' },
              { id: "pear", text: "Pear" },
            ],
            value: "apple",
            ...(menu ? { menu } : {}),
          });
          mount.replaceChildren(fixture.measuredSelect.element);
          fixture.measuredSelect.open();
        }, { variant, dense });
        const popup = page.locator(".mtrl-select__menu");
        await popup.waitFor({ state: "visible" });
        await settle(page, { target: ".mtrl-select__menu" });
        const item = await page.evaluate(() => {
          const el = document.querySelector(".mtrl-select__menu > .mtrl-menu__list > .mtrl-menu__item") as HTMLElement;
          const cs = getComputedStyle(el);
          const icon = el.querySelector(".mtrl-menu__item-icon") as HTMLElement | null;
          const svg = icon?.querySelector("svg") as SVGElement | null;
          const iconBox = icon?.getBoundingClientRect();
          const svgBox = svg?.getBoundingClientRect();
          return {
            minHeight: cs.minHeight,
            height: Math.round(el.getBoundingClientRect().height),
            paddingTop: cs.paddingTop,
            paddingBottom: cs.paddingBottom,
            paddingLeft: cs.paddingLeft,
            paddingRight: cs.paddingRight,
            fontSize: cs.fontSize,
            fontWeight: cs.fontWeight,
            iconWidth: iconBox ? Math.round(iconBox.width) : 0,
            iconHeight: iconBox ? Math.round(iconBox.height) : 0,
            svgWidth: svgBox ? Math.round(svgBox.width) : 0,
            svgHeight: svgBox ? Math.round(svgBox.height) : 0,
          };
        });
        const wantMinHeight = dense ? "32px" : "48px";
        const wantHeight = dense ? 32 : 48;
        const wantPadY = dense ? "4px" : variant === "vertical" ? "8px" : "12px";
        const wantPadL = dense ? "12px" : variant === "vertical" ? "16px" : "12px";
        const wantPadR = dense ? "32px" : variant === "vertical" ? "16px" : "12px";
        const wantWeight = dense ? "400" : "500";
        const wantIcon = dense ? 16 : 24;
        const pass = item.minHeight === wantMinHeight
          && item.height === wantHeight
          && item.paddingTop === wantPadY
          && item.paddingBottom === wantPadY
          && item.paddingLeft === wantPadL
          && item.paddingRight === wantPadR
          && item.fontSize === "14px"
          && item.fontWeight === wantWeight
          && item.iconWidth === wantIcon
          && item.iconHeight === wantIcon
          && item.svgWidth === wantIcon
          && item.svgHeight === wantIcon;
        if (!pass) {
          failures.push(`${engine} ${variant} dense=${dense}: minHeight=${item.minHeight} (want ${wantMinHeight}), height=${item.height} (want ${wantHeight}), padding=${item.paddingTop} ${item.paddingRight} ${item.paddingBottom} ${item.paddingLeft} (want ${wantPadY} ${wantPadR} ${wantPadY} ${wantPadL}), font=${item.fontSize}/${item.fontWeight} (want 14px/${wantWeight}), icon=${item.iconWidth}x${item.iconHeight} svg=${item.svgWidth}x${item.svgHeight} (want ${wantIcon}x${wantIcon})`);
        }
      }
    }
  } finally {
    await harness.close();
  }

  assert.deepEqual(failures, [], "Select check and menu density");
  console.log(`Select check and menu density passed in ${engine}.`);
});
