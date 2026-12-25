// Converted from scripts/check-timepicker-input-focus-border.ts
import assert from "node:assert/strict";
import type { TimePickerComponent, TimePickerConfig } from "../src/components/timepicker/types";
import { settle } from "../scripts/browser-settle";
import type { Engine } from "../scripts/conformance/measure";
import { createSpecHarness } from "./harness";
import { engines, test } from "./fixtures";

type Fixture = {
  mtrl: { createTimePicker(config: TimePickerConfig): TimePickerComponent };
  measuredPicker?: TimePickerComponent;
};

engines("chromium", "firefox", "webkit");

test("timepicker input focus border", async ({ launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const failures: string[] = [];
  const harness = await createSpecHarness({ component: "timepicker", engine }, await launchBrowser());
  const { page } = harness;

  try {
    for (const direction of ["ltr", "rtl"] as const) {
    for (const mode of ["light", "dark"] as const) {
      for (const format of ["12h", "24h"] as const) {
        const expected = await page.evaluate(({ mode, format, direction }) => {
          document.documentElement.dataset.themeMode = mode;
          // Inherited from a CSS declaration, not the dir attribute.
          document.documentElement.removeAttribute("dir");
          document.documentElement.style.direction = direction;
          const fixture = window as unknown as Fixture;
          fixture.measuredPicker?.destroy();
          fixture.measuredPicker = fixture.mtrl.createTimePicker({
            type: "input", format, showSeconds: format === "24h", value: "14:30", title: "Appointment",
          });
          document.querySelector("#mount")!.replaceChildren(fixture.measuredPicker.element);
          fixture.measuredPicker.open();
          const probe = document.createElement("span");
          const role = (name: string) => {
            probe.style.color = `var(--mtrl-sys-color-${name})`;
            return getComputedStyle(probe).color;
          };
          document.body.append(probe);
          const colors = { primary: role("primary"), secondary: role("secondary") };
          probe.remove();
          return colors;
        }, { mode, format, direction });
        const dialog = page.locator(".mtrl-time-picker__dialog[open]");
        for (const part of format === "24h" ? ["hours", "minutes", "seconds"] : ["hours", "minutes"]) {
          const input = dialog.locator(`.mtrl-time-picker__${part}[type="text"]`);
          await dialog.getByRole("button", { name: "Cancel" }).focus();
          const read = () => input.evaluate(field => {
            const style = getComputedStyle(field);
            const box = field.getBoundingClientRect();
            const dialog = field.closest(".mtrl-time-picker__dialog");
            return {
              focused: field.matches(":focus"),
              page: getComputedStyle(document.documentElement).direction,
              dir: document.documentElement.getAttribute("dir"),
              dialog: dialog ? getComputedStyle(dialog).direction : "",
              field: getComputedStyle(field).direction,
              widths: [style.borderTopWidth, style.borderRightWidth, style.borderBottomWidth, style.borderLeftWidth],
              colors: [style.borderTopColor, style.borderRightColor, style.borderBottomColor, style.borderLeftColor],
              borderStyle: style.borderTopStyle, outlineStyle: style.outlineStyle,
              outlineWidth: style.outlineWidth, outlineColor: style.outlineColor,
              outlineOffset: style.outlineOffset, size: [box.width, box.height],
            };
          });
          const rest = await settle(page, { read });
          await input.click();
          const focused = await settle(page, { read });
          const pass = rest && focused && !rest.focused && focused.focused &&
            rest.page === direction && focused.page === direction && rest.dir === null && focused.dir === null &&
            rest.dialog === direction && focused.dialog === direction &&
            rest.field === "ltr" && focused.field === "ltr" &&
            rest.widths.every(width => width === "0px") &&
            focused.widths.every(width => width === "2px") &&
            focused.colors.every(color => color === expected.primary) &&
            focused.borderStyle === "solid" && (focused.outlineStyle === "none" || focused.outlineWidth === "0px") &&
            rest.size.every((value, index) => value === focused.size[index]);
          const line = `${engine} ${direction} ${mode} ${format} ${part}: ${pass ? "PASS" : "FAIL"} | page=${focused?.page} dialog=${focused?.dialog} field=${focused?.field} | rest ${rest?.widths[0]} | focused=${focused?.focused} ${focused?.widths[0]} ${focused?.colors[0]}, expected 2px Primary (${expected.primary}) | ring ${focused?.outlineStyle} ${focused?.outlineWidth}, expected none on a click (not ${expected.secondary}) | box ${rest?.size.join("×")} → ${focused?.size.join("×")}`;
          console.log(line);
          if (!pass) failures.push(line);
        }
      }
    }
    }
  } finally {
    await harness.close();
  }

  assert.equal(failures.length, 0, "Focused time input border failures");
  console.log(`Focused time input borders passed in ${engine}.`);
});
