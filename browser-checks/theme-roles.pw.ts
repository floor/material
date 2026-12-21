/**
 * Every hand-written theme declares the shadow and scrim color roles, and
 * the effects built from them really paint.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { engines, test, type BrowserContext } from "./fixtures";

engines("chromium");

test("theme roles declare shadow and scrim and paint them", async ({ launch }) => {
  const repoRoot = resolve(".");
  const compile = (source: string): string =>
    sass.compileString(`@use "${source}";`, {
      loadPaths: [resolve(repoRoot, "src/styles")],
      style: "compressed",
      logger: sass.Logger.silent,
    }).css;

  const themeCss = [
    compile("themes/baseline"),
    compile("themes/neutral"),
    compile("themes/vibrant"),
    compile("themes/expressive"),
    compile("themes/fidelity"),
    compile("themes/content"),
    compile("themes/monochrome"),
    compile("themes/rainbow"),
    compile("themes/fruit-salad"),
    compile("themes/highcontrast"),
    compile("components/dialog"),
  ].join("\n");

  const entrySource = `
import { createDialog } from ${JSON.stringify(resolve(repoRoot, "src/index.ts"))};
window.api = { createDialog };
window.ready = true;
`;
  const bundle = await Bun.build({
    entrypoints: ["theme-roles-entry.ts"],
    target: "browser",
    plugins: [
      {
        name: "virtual-entry",
        setup(build) {
          build.onResolve({ filter: /^theme-roles-entry\.ts$/ }, () => ({
            path: resolve(repoRoot, "theme-roles-entry.ts"),
          }));
          build.onLoad({ filter: /theme-roles-entry\.ts$/ }, () => ({ contents: entrySource, loader: "ts" }));
        },
      },
    ],
  });
  assert(bundle.success, String(bundle.logs));

  const bundleJs = await bundle.outputs[0]!.text();
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const url = new URL(request.url);
      if (url.pathname === "/bundle.js") return new Response(bundleJs, { headers: { "Content-Type": "text/javascript" } });
      return new Response(
        `<!doctype html><html data-theme="baseline"><head><meta charset="utf-8"><style id="themes">${themeCss}</style></head><body></body></html>`,
        { headers: { "Content-Type": "text/html" } },
      );
    },
  });

  const browser = (await launch({ headless: true })) as BrowserContext;
  try {
    const page = await browser.browser()!.newPage({ viewport: { width: 900, height: 700 } });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`http://127.0.0.1:${server.port}`);
    await page.addScriptTag({ content: await bundle.outputs[0]!.text() });
    await page.waitForFunction(() => (window as unknown as { ready?: boolean }).ready === true);

    const themes = [
      "neutral",
      "vibrant",
      "expressive",
      "fidelity",
      "content",
      "monochrome",
      "rainbow",
      "fruit-salad",
      "highcontrast",
    ] as const;
    for (const mode of ["light", "dark"] as const) {
      for (const theme of themes) {
        const state = await page.evaluate(
          ({ theme, mode }) => {
            document.documentElement.dataset.theme = theme;
            document.documentElement.dataset.themeMode = mode;
            const rootStyle = getComputedStyle(document.documentElement);
            const dialog = (
              window as unknown as {
                api: { createDialog: (c?: object) => { element: HTMLElement; open: () => void; destroy: () => void } };
              }
            ).api.createDialog({ headline: "Roles" });
            document.body.append(dialog.element);
            dialog.open();
            const scrim = dialog.element.querySelector(".mtrl-dialog__scrim") as HTMLElement | null;
            const scrimColor = scrim ? getComputedStyle(scrim).backgroundColor : "missing";
            dialog.destroy();
            return {
              shadow: rootStyle.getPropertyValue("--mtrl-sys-color-shadow").trim(),
              scrim: rootStyle.getPropertyValue("--mtrl-sys-color-scrim").trim(),
              scrimColor,
            };
          },
          { theme, mode },
        );
        const label = `${theme}/${mode}`;
        assert.equal(state.shadow, "#000000", `${label}: --mtrl-sys-color-shadow is "${state.shadow}"`);
        assert.equal(state.scrim, "#000000", `${label}: --mtrl-sys-color-scrim is "${state.scrim}"`);
        assert.ok(
          !/rgba\(0, 0, 0, 0\)|transparent|^none$/.test(state.scrimColor),
          `${label}: the open dialog's scrim paints (${state.scrimColor})`,
        );
      }
    }
    assert.deepEqual(errors, [], "no page errors");

    // The standalone path: a consumer loading one packed per-theme file gets
    // that sheet alone — the :where(:root) defaults of the base layer do not
    // ride along, so an undeclared role is empty and every effect built from
    // it is invalid at computed-value time. A probe element carries a
    // box-shadow and a color-mix background built from the two roles.
    for (const theme of ["neutral", "vibrant", "expressive", "highcontrast"] as const) {
      const sheet = compile(`themes/${theme}`);
      for (const mode of ["light", "dark"] as const) {
        const state = await page.evaluate(
          ({ theme, mode, sheet }) => {
            document.documentElement.dataset.theme = theme;
            document.documentElement.dataset.themeMode = mode;
            // The full-sheet style element from the shared-sheet phase goes too:
            // a standalone consumer loads nothing else.
            document.getElementById("themes")?.remove();
            let style = document.getElementById("standalone");
            if (!style) {
              style = document.createElement("style");
              style.id = "standalone";
              document.head.append(style);
            }
            style.textContent = sheet;
            const probe = document.createElement("div");
            probe.style.cssText =
              "position:absolute;top:-9999px;box-shadow:0 4px 8px var(--mtrl-sys-color-shadow);background:color-mix(in srgb, var(--mtrl-sys-color-scrim) 60%, transparent)";
            document.body.append(probe);
            const rootStyle = getComputedStyle(document.documentElement);
            const result = {
              shadow: rootStyle.getPropertyValue("--mtrl-sys-color-shadow").trim(),
              scrim: rootStyle.getPropertyValue("--mtrl-sys-color-scrim").trim(),
              box: getComputedStyle(probe).boxShadow,
              mixed: getComputedStyle(probe).backgroundColor,
            };
            probe.remove();
            return result;
          },
          { theme, mode, sheet },
        );
        const label = `${theme}/${mode} standalone`;
        assert.equal(state.shadow, "#000000", `${label}: --mtrl-sys-color-shadow is "${state.shadow}"`);
        assert.equal(state.scrim, "#000000", `${label}: --mtrl-sys-color-scrim is "${state.scrim}"`);
        assert.notEqual(state.box, "none", `${label}: the probe's box-shadow paints`);
        assert.ok(
          !/rgba\(0, 0, 0, 0\)|transparent/.test(state.mixed),
          `${label}: the color-mix scrim paints (${state.mixed})`,
        );
      }
    }
    console.log(
      "theme roles: shadow and scrim declared and painting in all six themes, light and dark, full sheet and standalone",
    );
  } finally {
    await browser.close();
    server.stop(true);
  }
});
