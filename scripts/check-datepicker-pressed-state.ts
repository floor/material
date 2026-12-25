// scripts/check-datepicker-pressed-state.ts
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type Locator, type Page } from "playwright";
import { launchChromium } from "./browser-profile";

const root = resolve(import.meta.dir, "..");
const demo = "/test/pages/components/datepicker/pressed-state.html";
const dist = resolve(root, "dist");
const server = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    const path = new URL(request.url).pathname;
    const file = resolve(root, `.${path}`);
    if (path === demo || file.startsWith(`${dist}/`)) return new Response(Bun.file(file));
    return new Response(null, { status: 404 });
  },
});

const layer = (role: string, base = "transparent") =>
  `color-mix(in srgb, var(--mtrl-sys-color-${role}) 10%, ${base})`;
const day = (dayOfMonth: string) => `[data-date="2025-08-${dayOfMonth}"]`;

async function checkPress(page: Page, target: Locator, id: string, expected: string, failures: string[], pseudo?: string, disabled = false, rippleRole?: string) {
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  assert.ok(box, id);
  const release = await target.evaluate(button => {
    const calendar = button.closest("dialog")!.getBoundingClientRect();
    return { x: calendar.left + calendar.width / 2, y: calendar.top + 8 };
  });
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  try {
    const paint = await target.evaluate((button, { pseudo, expected, rippleRole }) => {
      const sample = document.createElement("span");
      sample.style.backgroundColor = rippleRole ? `var(--mtrl-sys-color-${rippleRole})` : expected;
      document.body.append(sample);
      const reference = getComputedStyle(sample).backgroundColor;
      sample.remove();
      const wave = button.querySelector(".mtrl-ripple-wave.active");
      const style = rippleRole && wave ? getComputedStyle(wave) : null;
      return {
        actual: style?.backgroundColor ?? getComputedStyle(button, pseudo).backgroundColor,
        opacity: style?.opacity,
        reference,
        active: button.matches(":active"),
        disabled: button.matches(":disabled"),
      };
    }, { pseudo, expected, rippleRole });
    const reading = `${id} ${paint.actual}${rippleRole ? ` at ${paint.opacity}` : ""}, expected ${paint.reference} (${expected})`;
    console.log(reading);
    if (paint.actual !== paint.reference || (rippleRole && paint.opacity !== "0.1") ||
        paint.disabled !== disabled || (!disabled && !paint.active)) {
      failures.push(`${reading}, active=${paint.active}, disabled=${paint.disabled}`);
    }
  } finally {
    // Release on the calendar itself so the case neither activates the button
    // nor dismisses a modal through its backdrop.
    await page.mouse.move(release.x, release.y);
    await page.mouse.up();
  }
}

async function check(page: Page, engine: string, failures: string[]) {
  for (const theme of ["light", "dark"]) {
    for (const form of ["factory", "element"]) {
      for (const variant of ["modal", "docked"]) {
        await page.goto(new URL(demo, server.url).href);
        await page.locator("#theme").selectOption(theme);
        await page.locator("#form").selectOption(form);
        await page.locator("#variant").selectOption(variant);
        await page.getByRole("button", { name: "Open sample picker" }).click();
        const calendar = page.locator("dialog.mtrl-datepicker__calendar[open]");
        const check = (name: string, selector: string, expected: string, pseudo?: string, disabled?: boolean, rippleRole?: string) =>
          checkPress(page, calendar.locator(selector), `${engine} ${theme} ${form} ${variant} ${name}`,
            expected, failures, pseudo, disabled, rippleRole);
        await check("selected day", day("15"), layer("on-primary"), "::after");
        // M3 md.comp.date-picker.{modal,docked}.date.unselected.pressed.state-layer.color = OnSurfaceVariant (#1068).
        await check("unselected day", day("16"), layer("on-surface-variant"), "::after");
        await check("disabled day", day("09"), "transparent", "::after", true);
        await check("next month", '[data-action="next"]', layer("on-surface-variant"), undefined, false, "on-surface-variant");
        await check("disabled previous month", '[data-action="prev"]', "transparent", undefined, true);
        if (variant === "modal") {
          await check("mode toggle", '[data-action="toggle-mode"]', layer("on-surface"), undefined, false, "on-surface");
          await calendar.locator('[data-action="year"]').click();
          await check("unselected year", '[data-year="2027"]', layer("on-surface-variant"), undefined, false, "on-surface-variant");
          await check("selected year", '[data-year="2025"]', layer("on-primary"), undefined, false, "on-primary");
        }
      }
    }
  }
}

try {
  const failures: string[] = [];
  for (const engine of ["chromium", "webkit"]) {
    const browser = engine === "chromium" ? await launchChromium() : await webkit.launch();
    try {
      const page = await browser.newPage();
      await page.setViewportSize({ width: 900, height: 900 });
      await page.emulateMedia({ reducedMotion: "reduce" });
      await check(page, engine, failures);
    } finally {
      await browser.close();
    }
  }
  assert.equal(failures.length, 0, failures.join("\n"));
} finally {
  server.stop(true);
}
console.log("Date picker pressed states passed in Chromium and WebKit.");
