// Converted from scripts/check-checkbox-selected-outline.ts
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import type { CheckboxComponent, CheckboxConfig } from "../src/components/checkbox/types";
import { settle } from "../scripts/browser-settle";
import type { Engine } from "../scripts/conformance/measure";
import { createSpecHarness } from "./harness";
import { engines, test } from "./fixtures";

type Fixture = {
  mtrl: { createCheckbox(config: CheckboxConfig): CheckboxComponent };
  measuredCheckbox?: CheckboxComponent;
};

engines("chromium", "webkit");

test("checkbox selected outline", async ({ launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const failures: string[] = [];
  const pictures = process.env.CHECKBOX_PICTURES;
  const states = ["rest", "hover", "focus", "pressed", "disabled"] as const;
  const harness = await createSpecHarness({ component: "checkbox", engine }, await launchBrowser());
  const { page } = harness;

  try {
    if (pictures) await mkdir(pictures, { recursive: true });
    for (const mode of ["light", "dark"] as const) {
      for (const state of [...states, "unselected"] as const) {
        await page.mouse.move(4, 4);
        await page.evaluate(({ mode, state }) => {
          document.documentElement.dataset.themeMode = mode;
          const fixture = window as unknown as Fixture;
          fixture.measuredCheckbox?.destroy();
          fixture.measuredCheckbox = fixture.mtrl.createCheckbox({
            ariaLabel: "Selected option",
            checked: state !== "unselected",
            disabled: state === "disabled",
          });
          const mount = document.querySelector<HTMLElement>("#mount")!;
          mount.style.cssText = "display:grid;place-items:center;width:66px;height:66px;background:var(--mtrl-sys-color-surface)";
          const entry = document.createElement("button");
          entry.type = "button";
          entry.style.cssText = "position:absolute;opacity:0;pointer-events:none";
          entry.setAttribute("aria-label", "Keyboard entry");
          mount.replaceChildren(entry, fixture.measuredCheckbox.element);
        }, { mode, state });
        const input = page.getByRole("checkbox");
        if (state === "focus") {
          await page.getByRole("button", { name: "Keyboard entry" }).focus();
          await page.keyboard.press("Tab");
        }
        if (state === "hover" || state === "pressed") await input.hover();
        if (state === "pressed") await page.mouse.down();
        const reading = await settle(page, { read: () => input.evaluate((target: HTMLInputElement) => {
          const icon = target.parentElement!.querySelector(".mtrl-checkbox__icon")!;
          const box = getComputedStyle(icon);
          const layer = getComputedStyle(icon, "::before");
          const size = (element: Element) => {
            const rect = element.getBoundingClientRect();
            return [rect.width, rect.height].join("×");
          };
          return {
            checked: target.checked,
            disabled: target.disabled,
            hovered: target.matches(":hover"),
            focused: target.matches(":focus-visible"),
            pressed: target.matches(":active"),
            border: box.borderTopWidth,
            borderColor: box.borderTopColor,
            box: size(icon),
            target: size(target),
            mark: size(icon.querySelector("svg")!),
            layer: `${layer.width}×${layer.height}`,
            ring: layer.outlineStyle === "none" ? "0px" : layer.outlineWidth,
          };
        }) });
        if (pictures) {
          const clip = await page.locator("#mount").boundingBox();
          assert(clip, "The checkbox has a picture area");
          await page.screenshot({ path: join(pictures, `${engine}-${mode}-${state}.png`), clip, scale: "css" });
        }
        if (state === "pressed") await page.mouse.up();
        const selected = state !== "unselected";
        const reached = reading?.checked === selected && reading.disabled === (state === "disabled") &&
          reading.hovered === (state === "hover" || state === "pressed") && reading.focused === (state === "focus") &&
          reading.pressed === (state === "pressed");
        const expected = selected ? "0px" : "2px";
        const pass = reading && reached && reading.border === expected && reading.box === "18×18" &&
          reading.target === "48×48" && reading.layer === "40px×40px" &&
          (!selected || reading.mark === "18×18") && reading.ring === (state === "focus" ? "3px" : "0px");
        const line = `${engine} ${mode} ${state}: ${pass ? "PASS" : "FAIL"} | state reached=${reached} | border=${reading?.border} ${reading?.borderColor}, expected ${expected} | box=${reading?.box} target=${reading?.target} mark=${reading?.mark} layer=${reading?.layer} ring=${reading?.ring}`;
        console.log(line);
        if (!pass) failures.push(line);
      }
    }
  } finally {
    await harness.close();
  }

  assert.equal(failures.length, 0, "Checkbox selected outline failures");
  console.log(`Checkbox selected outlines passed in ${engine}.`);
});
