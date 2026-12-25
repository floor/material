// Converted from scripts/check-switch-icon-and-shadow.ts
//
// Verifies in Chromium and WebKit that:
// 1. Selected switch icon paints `primary` (md.comp.switch.selected.{,hover,focus,pressed}.icon.color).
// 2. Enabled switch handle paints Level1 elevation with Shadow colour
//    (md.comp.switch.handle.elevation, md.comp.switch.handle.shadow-color).
// 3. Disabled switch handle drops to Level0 (box-shadow: none, md.comp.switch.disabled.handle.elevation).
// The script's `--skip-missing-webkit` flag is on no package.json line, so the
// spec runs the bare command: a WebKit that does not start fails the run.
import assert from "node:assert/strict";
import type { Browser } from "playwright";
import { parseColour } from "../scripts/conformance/matrix-colours";
import { elevationRole, shadowColour } from "../scripts/conformance/matrix-metrics";
import type { Engine } from "../scripts/conformance/measure";
import { createSpecHarness } from "./harness";
import { engines, test } from "./fixtures";

async function runEngine(browser: Browser, engine: Engine): Promise<void> {
  const harness = await createSpecHarness({ component: "switch", engine }, browser);
  const { page } = harness;
  const failures: string[] = [];
  try {
    for (const mode of ["light", "dark"] as const) {
      await page.evaluate((themeMode) => {
        document.documentElement.dataset.themeMode = themeMode;
        const host = document.querySelector("#mount")!;
        const { createSwitch } = (window as unknown as {
          mtrl: {
            createSwitch(config: {
              checked: boolean;
              disabled?: boolean;
              ariaLabel: string;
            }): { element: HTMLElement };
          };
        }).mtrl;
        const on = createSwitch({ checked: true, ariaLabel: "On" });
        on.element.id = "sw-on";
        const off = createSwitch({ checked: false, ariaLabel: "Off" });
        off.element.id = "sw-off";
        const disabled = createSwitch({ checked: false, disabled: true, ariaLabel: "Disabled" });
        disabled.element.id = "sw-disabled";
        const disabledOn = createSwitch({ checked: true, disabled: true, ariaLabel: "Disabled on" });
        disabledOn.element.id = "sw-disabled-on";
        const before = document.createElement("button");
        before.id = "before-sw";
        before.textContent = "before";
        host.replaceChildren(before, on.element, off.element, disabled.element, disabledOn.element);
      }, mode);

      const readIconAndExpected = async () => page.evaluate(() => {
        const icon = document.querySelector("#sw-on .mtrl-switch__thumb-icon")!;
        const probe = document.createElement("span");
        probe.style.color = "var(--mtrl-sys-color-primary)";
        document.body.append(probe);
        const expected = getComputedStyle(probe).color;
        probe.remove();
        return { actual: getComputedStyle(icon).color, expected };
      });

      const checkIcon = async (label: string) => {
        const { actual, expected } = await readIconAndExpected();
        const a = parseColour(actual);
        const e = parseColour(expected);
        if (a.hex !== e.hex || a.opacity !== e.opacity) {
          failures.push(`${engine} ${mode} selected icon (${label}) measured ${a.hex} at ${a.opacity}, expected primary ${e.hex} at ${e.opacity}`);
        }
      };

      await checkIcon("rest");

      await page.hover("#sw-on .mtrl-switch__input");
      await checkIcon("hover");
      await page.mouse.move(0, 0);

      await page.focus("#before-sw");
      await page.keyboard.press("Tab");
      await checkIcon("focus");

      const box = await page.locator("#sw-on .mtrl-switch__input").boundingBox();
      assert(box, `${engine} ${mode}: missing switch input box`);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      await checkIcon("pressed");
      await page.mouse.up();

      const shadows = await page.evaluate(() => ({
        off: getComputedStyle(document.querySelector("#sw-off .mtrl-switch__thumb")!).boxShadow,
        on: getComputedStyle(document.querySelector("#sw-on .mtrl-switch__thumb")!).boxShadow,
        disabled: getComputedStyle(document.querySelector("#sw-disabled .mtrl-switch__thumb")!).boxShadow,
        disabledOn: getComputedStyle(document.querySelector("#sw-disabled-on .mtrl-switch__thumb")!).boxShadow,
      }));

      for (const [name, raw] of [["unselected", shadows.off], ["selected", shadows.on]] as const) {
        const level = elevationRole(raw);
        const colour = shadowColour(raw);
        if (level !== "Level1") failures.push(`${engine} ${mode} ${name} handle elevation measured ${level ?? raw}, expected Level1`);
        if (colour !== "#000000") failures.push(`${engine} ${mode} ${name} handle shadow colour measured ${colour ?? "null"}, expected #000000`);
      }
      for (const [name, raw] of [["disabled-unselected", shadows.disabled], ["disabled-selected", shadows.disabledOn]] as const) {
        const level = elevationRole(raw);
        if (level !== "Level0") failures.push(`${engine} ${mode} ${name} handle elevation measured ${level ?? raw}, expected Level0`);
      }
    }
  } finally {
    await harness.close();
  }
  assert.equal(failures.length, 0, failures.join("\n"));
}

engines("chromium", "webkit");

test("switch icon and shadow", async ({ launchBrowser, browserName }) => {
  await runEngine(await launchBrowser(), browserName as Engine);
  console.log("Switch selected icon colour and handle elevation check passed.");
});
