// Converted from scripts/check-snackbar-close-insets.ts
import assert from "node:assert/strict";
import type { SnackbarComponent, SnackbarConfig } from "../src/components/snackbar/types";
import { settle } from "../scripts/browser-settle";
import type { Engine } from "../scripts/conformance/measure";
import { createSpecHarness } from "./harness";
import { engines, test } from "./fixtures";

type Fixture = {
  mtrl: { createSnackbar(config: SnackbarConfig): SnackbarComponent };
  measuredSnackbar?: SnackbarComponent;
};

engines("chromium");

test("snackbar close insets", async ({ launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const failures: string[] = [];
  const harness = await createSpecHarness({ component: "snackbar", engine }, await launchBrowser());
  const { page } = harness;
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const width of [900, 320]) {
      await page.setViewportSize({ width, height: 600 });
      for (const [direction, compactClose] of [["ltr", false], ["ltr", true], ["rtl", false], ["rtl", true]] as const) {
        await page.evaluate(({ direction, compactClose }) => {
          const fixture = window as unknown as Fixture;
          fixture.measuredSnackbar?.destroy();
          document.documentElement.dir = direction;
          fixture.measuredSnackbar = fixture.mtrl.createSnackbar({
            message: "Item stored successfully.",
            action: "Undo",
            dismissible: true,
            duration: "indefinite",
            ...(compactClose ? { compactClose } : {}),
          });
          fixture.measuredSnackbar.show();
        }, { direction, compactClose });
        await settle(page, { target: ".mtrl-snackbar" });
        const measured = await page.evaluate(() => {
          const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
          const container = box(".mtrl-snackbar");
          const close = box(".mtrl-snackbar__close");
          const glyph = box(".mtrl-snackbar__close svg");
          const action = box(".mtrl-snackbar__action");
          const message = box(".mtrl-snackbar__text");
          const rtl = document.documentElement.dir === "rtl";
          return {
            start: rtl ? close.right - glyph.right : glyph.left - close.left,
            end: rtl ? glyph.left - close.left : close.right - glyph.right,
            close: [close.width, close.height],
            glyph: [glyph.width, glyph.height],
            container: [container.width, container.height],
            actionStart: rtl ? container.right - action.right : action.left - container.left,
            message: [message.width, message.height],
          };
        });
        const name = `${width}px ${direction} ${compactClose ? "compact" : "default"}`;
        const inset = compactClose ? 8 : 12;
        const size = 24 + 2 * inset;
        console.log(`${engine} ${name} ${JSON.stringify(measured)}`);
        if (measured.start !== inset || measured.end !== inset || measured.close[0] !== size || measured.close[1] !== size ||
          measured.glyph[0] !== 24 || measured.glyph[1] !== 24) {
          failures.push(`${name} needs a 24px glyph within ${inset}px insets and a ${size}px target`);
        }
      }
    }
  } finally {
    await harness.close();
  }
  assert.equal(failures.length, 0, failures.join("\n"));
  console.log(`Snackbar close glyph insets passed in ${engine}.`);
});
