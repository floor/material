import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import { baseElementsStyles } from "../scripts/style-manifest";
import { engines, test, type Page } from "./fixtures";

const root = resolve(import.meta.dir, "..");
const compile = (source: string) => compileString(`@use "${source}";`, {
  loadPaths: [resolve(root, "src/styles")],
  logger: Logger.silent,
}).css;

const pictures: string | undefined = undefined;
let css: string;
let bundleText: string;

engines("chromium", "webkit");
test.use({ contextOptions: { viewport: { width: 420, height: 240 }, reducedMotion: "reduce" } });

test.beforeAll(async () => {
  css = compile("components/bottom-app-bar");
  const bundle = await Bun.build({
    entrypoints: ["bottom-app-bar-slots-entry.ts"],
    format: "iife",
    target: "browser",
    plugins: [{
      name: "bottom-app-bar-slots-fixture",
      setup(build) {
        build.onResolve({ filter: /^bottom-app-bar-slots-entry\.ts$/ }, () => ({
          path: resolve(root, "bottom-app-bar-slots-entry.ts"),
        }));
        build.onLoad({ filter: /bottom-app-bar-slots-entry\.ts$/ }, () => ({
          contents: `
            import { defineBottomAppBar } from "./src/elements/bottom-app-bar";
            import { registerStyles } from "./src/elements/styles";
            import createBottomAppBar from "./src/components/bottom-app-bar";
            import createButton from "./src/components/button";
            registerStyles({ "bottom-app-bar": ${JSON.stringify(css)} });
            defineBottomAppBar();
            for (const fixture of document.querySelectorAll(".factory")) {
              const bar = createBottomAppBar();
              bar.addAction(fixture.querySelector(".action"));
              const fab = fixture.querySelector(".fab");
              if (fab) bar.addFab(fab);
              fixture.append(bar.element);
            }
            window.api = { createBottomAppBar, createButton };
          `,
          loader: "ts",
        }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  bundleText = await bundle.outputs[0]!.text();
  if (pictures) await mkdir(pictures, { recursive: true });
});

async function check(page: Page, engine: string): Promise<number> {
  let failures = 0;
  const action = '<button class="action" aria-label="Menu" type="button">☰</button>';
  const fab = '<button class="fab" slot="fab" aria-label="Add" type="button">+</button>';
  const mount = async (direction: "ltr" | "rtl") => {
    await page.setContent(`<!doctype html>
    <html lang="en" dir="${direction}" data-theme="baseline">
      <style>
        body { margin: 0; }
        .fixture { position: relative; display: block; height: 112px; }
        button { width: 24px; height: 24px; padding: 0; border: 0;
          border-radius: 50%; background: transparent; font: 20px/1 sans-serif; }
      </style>
      <m-bottom-app-bar class="fixture" id="element">${action}${fab}</m-bottom-app-bar>
      <div class="fixture factory" id="factory">${action}${fab}</div>
      <m-bottom-app-bar class="fixture" id="element-plain">${action}</m-bottom-app-bar>
      <div class="fixture factory" id="factory-plain">${action}</div>
    </html>`);
    await page.addStyleTag({ content: baseElementsStyles.map(compile).join("\n") + css });
    await page.addScriptTag({ content: bundleText });
  };
  await mount("ltr");

  const surfaceHeight = async (selector: string): Promise<number> =>
    ((await page.locator(`${selector} .mtrl-bottom-app-bar`).boundingBox())!).height;
  for (const selector of ["#element", "#factory", "#element-plain", "#factory-plain"]) {
    const height = await surfaceHeight(selector);
    assert.ok(Math.abs(height - 80) <= 0.5, `${engine} ${selector}: bar height ${height}px, expected 80px`);
  }

  for (const kind of ["element", "factory"]) {
    for (const slot of ["action", "fab"]) {
      const button = page.locator(`#${kind} .${slot}`);
      const box = (await button.boundingBox())!;
      const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
      const rest = await button.evaluate((element, center) => {
        const before = getComputedStyle(element, "::before");
        return {
          hit: document.elementFromPoint(center.x, center.y - 22) === element,
          content: before.content,
          opacity: before.opacity,
        };
      }, point);

      await page.mouse.move(point.x, point.y);
      await page.mouse.down();
      try {
        const pressed = await button.evaluate((element) => {
          const before = getComputedStyle(element, "::before");
          const after = getComputedStyle(element, "::after");
          const probe = document.createElement("span");
          probe.style.color = "var(--mtrl-sys-color-on-surface)";
          document.body.append(probe);
          const onSurface = getComputedStyle(probe).color;
          probe.remove();
          return {
            active: element.matches(":active"),
            content: before.content,
            opacity: Number(before.opacity),
            onSurface: before.backgroundColor === onSurface,
            width: after.width,
            height: after.height,
          };
        });
        if (pictures && kind === "element") {
          await page.locator("#element").screenshot({ path: resolve(pictures, `${engine}-${slot}.png`) });
        }

        const generated = (content: string) => content !== "none" && content !== "normal";
        const pass = pressed.active && generated(pressed.content) && pressed.opacity === 0.1 && pressed.onSurface
          && generated(rest.content) && rest.opacity === "0" && rest.hit
          && pressed.width === "48px" && pressed.height === "48px";
        const opacity = pressed.opacity === 0.1 ? "0.10" : String(pressed.opacity);
        console.log(
          `${engine} ${kind} ${slot}: ${pass ? "PASS" : "FAIL"}`
          + ` | ::before content=${pressed.content}, opacity=${opacity}, on-surface=${pressed.onSurface}`
          + ` | ::after box=${pressed.width} × ${pressed.height}, hit=${rest.hit}`
          + ` | :active=${pressed.active}, rest ::before content=${rest.content}, opacity=${rest.opacity}`,
        );
        if (!pass) failures++;
      } finally {
        await page.mouse.up();
      }
    }
  }

  for (const direction of ["ltr", "rtl"] as const) {
    if (direction === "rtl") {
      await page.goto("about:blank");
      await mount(direction);
    }
    for (const kind of ["element", "factory"]) {
      for (const [suffix, expected] of [["-plain", "4px"], ["", "16px"]] as const) {
        const padding = await page.locator(`#${kind}${suffix} .mtrl-bottom-app-bar`).evaluate((surface, dir) => {
          const style = getComputedStyle(surface);
          return dir === "rtl" ? [style.paddingRight, style.paddingLeft] : [style.paddingLeft, style.paddingRight];
        }, direction);
        const pass = padding[0] === "4px" && padding[1] === expected;
        console.log(`${engine} ${kind}${suffix} ${direction}: ${pass ? "PASS" : "FAIL"} | start/end ${padding.join("/")}, expected 4px/${expected}`);
        if (!pass) failures++;
      }
    }
  }
  return failures;
}

test("bottom app bar slots", async ({ page, browserName }) => {
  console.log("Expected while :active: generated ::before with opacity 0.10 and on-surface color, ::after box 48px × 48px with a hit outside the button border box. Expected at rest: generated ::before with opacity 0.");
  const failures = await check(page, browserName);
  if (failures) {
    throw new Error(`Bottom app bar slots check failed in ${failures} case(s).`);
  }
  console.log("Bottom app bar slots check passed.");
});

test("bottom app bar library buttons keep their variant label colour", async ({ page, browserName }) => {
  await page.setContent(`<!doctype html><html lang="en" data-theme="baseline"><body></body></html>`);
  await page.addStyleTag({ content: compile("main") });
  await page.addScriptTag({ content: bundleText });

  const rows = await page.evaluate(async () => {
    const { createBottomAppBar, createButton } = (window as unknown as {
      api: {
        createBottomAppBar: () => { element: HTMLElement; addAction: (element: HTMLElement) => void };
        createButton: (config: { text: string; variant: string }) => { element: HTMLButtonElement };
      };
    }).api;
    const colour = (element: Element): string => getComputedStyle(element).color;
    const factory = createBottomAppBar();
    const host = document.createElement("m-bottom-app-bar");
    document.body.append(factory.element, host);

    const buttons: Array<{ kind: string; variant: string; button: HTMLElement; expected: string }> = [];
    const add = (variant: string, create: () => HTMLElement, expected: string) => {
      const inFactory = create();
      const inElement = create();
      factory.addAction(inFactory);
      host.append(inElement);
      buttons.push(
        { kind: "factory", variant, button: inFactory, expected },
        { kind: "element", variant, button: inElement, expected },
      );
    };
    for (const variant of ["filled", "tonal", "elevated", "outlined", "text"]) {
      const create = () => createButton({ text: variant, variant }).element;
      const outside = create();
      document.body.append(outside);
      add(variant, create, colour(outside));
      outside.remove();
    }
    // A bare button still takes the colour of the bar.
    add("bare", () => document.createElement("button"), colour(factory.element));
    await new Promise((resolve) => setTimeout(resolve, 60));
    return buttons.map(({ kind, variant, button, expected }) => ({ kind, variant, color: colour(button), expected }));
  });

  for (const row of rows) {
    assert.equal(row.color, row.expected, `${browserName} ${row.kind} ${row.variant}: ${row.color} !== ${row.expected}`);
  }
  console.log(`Passed bottom app bar button colours: ${rows.length} buttons in ${browserName}.`);
});
