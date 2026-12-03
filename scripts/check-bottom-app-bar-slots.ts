import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { webkit, type Page } from "playwright";
import { compileString, Logger } from "sass";
import { launchChromium } from "./browser-profile";
import { baseElementsStyles } from "./style-manifest";

const root = resolve(import.meta.dir, "..");
const compile = (source: string) => compileString(`@use "${source}";`, {
  loadPaths: [resolve(root, "src/styles")],
  logger: Logger.silent,
}).css;

const css = compile("components/bottom-app-bar");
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
          registerStyles({ "bottom-app-bar": ${JSON.stringify(css)} });
          defineBottomAppBar();
          for (const fixture of document.querySelectorAll(".factory")) {
            const bar = createBottomAppBar();
            bar.addAction(fixture.querySelector(".action"));
            const fab = fixture.querySelector(".fab");
            if (fab) bar.addFab(fab);
            fixture.append(bar.element);
          }
        `,
        loader: "ts",
      }));
    },
  }],
});

const pictures = process.argv.find((arg) => arg.startsWith("--pictures="))?.slice("--pictures=".length);
if (pictures) await mkdir(pictures, { recursive: true });

const options = { viewport: { width: 420, height: 240 }, reducedMotion: "reduce" as const };
let failures = 0;

async function check(page: Page, engine: string) {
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
    await page.addScriptTag({ content: await bundle.outputs[0]!.text() });
  };
  await mount("ltr");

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
}

console.log("Expected while :active: generated ::before with opacity 0.10 and on-surface color, ::after box 48px × 48px with a hit outside the button border box. Expected at rest: generated ::before with opacity 0.");
const chromium = await launchChromium(options);
try {
  await check(await chromium.newPage(), "chromium");
} finally {
  await chromium.close();
}
const safari = await webkit.launch();
try {
  await check(await safari.newPage(options), "webkit");
} finally {
  await safari.close();
}
if (failures) {
  console.error(`Bottom app bar slots check failed in ${failures} case(s).`);
  process.exitCode = 1;
} else {
  console.log("Bottom app bar slots check passed.");
}
