// Converted from scripts/check-text-field-pressed-state.ts
import assert from "node:assert/strict";
import { resolve } from "node:path";
import type { Locator } from "@playwright/test";
import { engines, test, type Page } from "./fixtures";

const root = resolve(import.meta.dir, "..");
const demo = "/test/pages/components/text-field/pressed-state.html";
const dist = resolve(root, "dist");

let server: ReturnType<typeof Bun.serve>;

async function layer(button: Locator) {
  return button.evaluate(el => {
    const style = getComputedStyle(el, "::before");
    const opacity = Number(style.opacity);
    const roleProbe = document.createElement("span");
    document.body.append(roleProbe);
    let colour = "none";
    if (opacity > 0) {
      colour = style.backgroundColor;
      for (const role of ["on-surface-variant", "on-error-container", "error"]) {
        roleProbe.style.color = `var(--mtrl-sys-color-${role})`;
        if (getComputedStyle(roleProbe).color === style.backgroundColor) {
          colour = role;
          break;
        }
      }
    }
    roleProbe.remove();
    return { colour, opacity, active: el.matches(":active") };
  });
}

async function check(page: Page, engine: string, failures: string[]) {
  await page.goto(new URL(demo, server.url).href);
  for (const theme of ["light", "dark"]) {
    await page.locator("#theme").selectOption(theme);
    for (const form of ["factory", "element"]) {
      for (const variant of ["filled", "outlined"]) {
        for (const state of ["normal", "error", "disabled"]) {
          const button = page.locator(`#${form}-${variant}-${state}`).getByRole("button", { name: "Clear display name" });
          await button.scrollIntoViewIfNeeded();
          const box = await button.boundingBox();
          assert.ok(box);
          await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
          const hover = await layer(button);
          const disabled = state === "disabled";
          const hoverColour = disabled ? "none" : state === "error" ? "on-error-container" : "on-surface-variant";
          const pressColour = state === "error" ? "error" : hoverColour;
          const id = `${engine} ${theme} ${form} ${variant} ${state}`;
          if (hover.colour !== hoverColour || hover.opacity !== (disabled ? 0 : 0.08)) {
            failures.push(`${id} hover ${hover.colour} at ${hover.opacity}, expected ${hoverColour} at ${disabled ? 0 : 0.08}`);
          }
          await page.mouse.down();
          try {
            const held = await layer(button);
            const opacity = disabled ? 0 : 0.10;
            const reading = `${id} press ${held.colour} at ${held.opacity}, expected ${pressColour} at ${opacity}`;
            console.log(reading);
            if (held.colour !== pressColour || held.opacity !== opacity || (!disabled && !held.active)) {
              failures.push(held.active || disabled ? reading : `${reading} with :active`);
            }
          } finally {
            await page.mouse.up();
          }
        }
      }
    }
  }
}

engines("chromium", "webkit");
test.use({ contextOptions: { viewport: { width: 900, height: 900 } } });

test.beforeAll(() => {
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      const file = resolve(root, `.${path}`);
      if (path === demo || file.startsWith(`${dist}/`)) return new Response(Bun.file(file));
      return new Response(null, { status: 404 });
    },
  });
});

test.afterAll(() => {
  server.stop(true);
});

test("text field trailing action pressed state", async ({ page, browserName: engine }) => {
  const failures: string[] = [];
  await check(page, engine, failures);
  assert.equal(failures.length, 0, failures.join("\n"));
  console.log("Text field trailing action pressed state passed in Chromium and WebKit.");
});
