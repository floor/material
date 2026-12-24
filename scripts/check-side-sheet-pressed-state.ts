// scripts/check-side-sheet-pressed-state.ts
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type Page } from "playwright";
import { launchChromium } from "./browser-profile";
import { settle } from "./browser-settle";

const root = resolve(import.meta.dir, "..");
const demo = "/test/pages/components/side-sheet/pressed-state.html";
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

async function check(page: Page, engine: string, failures: string[]) {
  await page.goto(new URL(demo, server.url).href);
  for (const theme of ["light", "dark"]) {
    await page.locator("#theme").selectOption(theme);
    for (const direction of ["ltr", "rtl"]) {
      await page.locator("#direction").selectOption(direction);
      for (const form of ["factory", "element"]) {
        await page.locator("#form").selectOption(form);
        for (const variant of ["standard", "modal"]) {
          await page.locator("#variant").selectOption(variant);
          for (const point of ["centre", "expanded edge"]) {
            await page.getByRole("button", { name: "Open sample side sheet" }).click();
            const close = page.getByRole("button", { name: "Close", exact: true });
            await close.waitFor({ state: "visible" });
            await settle(page);
            const box = await close.boundingBox();
            assert.ok(box);
            const x = point === "centre" ? box.x + box.width / 2 : box.x - 3;
            await page.mouse.move(x, box.y + box.height / 2);
            await page.mouse.down();
            try {
              const paint = await close.evaluate(button => {
                // On a real IconButton with ripple, the held .mtrl-ripple-wave
                // paints the 0.10 pressed state layer (while ::before drops to 0).
                const wave = button.querySelector<HTMLElement>(".mtrl-ripple-wave");
                const state = wave ? getComputedStyle(wave) : getComputedStyle(button, "::before");
                return {
                  background: state.backgroundColor,
                  closeColour: getComputedStyle(button).color,
                  opacity: Number(state.opacity),
                  active: button.matches(":active"),
                  waves: button.querySelectorAll(".mtrl-ripple-wave").length,
                };
              });
              const reading = `${engine} ${theme} ${direction} ${form} ${variant} ${point} ${paint.background} at ${paint.opacity}, close colour ${paint.closeColour}, active=${paint.active}, waves=${paint.waves}`;
              console.log(reading);
              // StateTokens.PressedStateLayerOpacity is 0.1 at the Compose pin.
              if (!paint.active || paint.waves !== 1 || paint.opacity !== 0.1 || paint.background !== paint.closeColour) failures.push(reading);
            } finally {
              await page.mouse.up();
            }
            // Let the product close, even in a red case where the expanded
            // target did not receive the pointer press.
            if (await close.isVisible()) await page.keyboard.press("Escape");
            await close.waitFor({ state: "hidden" });
          }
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
      const page = await browser.newPage({ viewport: { width: 900, height: 900 }, reducedMotion: "reduce" });
      await check(page, engine, failures);
    } finally {
      await browser.close();
    }
  }
  assert.equal(failures.length, 0, failures.join("\n"));
} finally {
  server.stop(true);
}
console.log("Side sheet close pressed state passed in Chromium and WebKit.");
