/**
 * The selected drawer label defaults to LabelLargeProminent (700), and the
 * weight override applies only to the selected label, as a factory and as an
 * element.
 *
 * Converted from scripts/check-drawer-label-weight.ts: its loop over Chromium
 * and WebKit is gone, and each project runs the body once. Its build and its
 * server start in `beforeAll`; the server stops in `afterAll`.
 */
import assert from "node:assert/strict";
import { compileString, Logger } from "sass";
import { engines, test } from "./fixtures";

let server: ReturnType<typeof Bun.serve>;

test.beforeAll(async () => {
  const css = compileString('@use "themes/baseline"; @use "components/drawer";', {
    loadPaths: ["src/styles"],
    logger: Logger.silent,
  }).css;
  const bundle = await Bun.build({
    entrypoints: ["src/components/drawer/index.ts", "src/elements/navigation-drawer.ts"],
    root: "src",
    naming: "[dir]/[name].js",
    target: "browser",
  });
  assert(bundle.success, String(bundle.logs));
  const modules = new Map(bundle.outputs.map(output => [output.path.replace(/^\./, ""), output]));
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const output = modules.get(new URL(request.url).pathname);
      if (output) return new Response(output, { headers: { "Content-Type": "text/javascript" } });
      return new Response(`<!doctype html><html data-theme="baseline"><head><style>${css}</style></head><body>
      <m-navigation-drawer id="element" value="home" open>
        <m-navigation-drawer-item value="home">Home</m-navigation-drawer-item>
        <m-navigation-drawer-item value="profile">Profile</m-navigation-drawer-item>
      </m-navigation-drawer>
      <script type="module">
        import createDrawer from "/components/drawer/index.js";
        import { defineNavigationDrawer } from "/elements/navigation-drawer.js";
        defineNavigationDrawer();
        const factory = createDrawer({
          open: true, items: [{ id: "home", label: "Home", active: true }, { id: "profile", label: "Profile" }],
        });
        const host = document.getElementById("element");
        const style = document.createElement("style");
        style.textContent = document.querySelector("style").textContent;
        host.shadowRoot.append(style);
        factory.element.id = "factory";
        document.body.append(factory.element);
        document.body.dataset.ready = "true";
      </script></body></html>`, { headers: { "Content-Type": "text/html" } });
    },
  });
});

test.afterAll(() => {
  server.stop(true);
});

engines("chromium", "webkit");

test.use({ plainChromium: true });

test("drawer label weight", async ({ page, browserName }) => {
  const failures: string[] = [];
  await page.goto(server.url.href);
  await page.locator('[data-ready="true"]').waitFor();
  for (const id of ["factory", "element"]) {
    const host = page.locator(`#${id}`);
    const selected = host.locator('.mtrl-drawer__item[data-id="home"] .mtrl-drawer__item-label');
    const rest = host.locator('.mtrl-drawer__item[data-id="profile"] .mtrl-drawer__item-label');
    const weight = await selected.evaluate(el => getComputedStyle(el).fontWeight);
    await host.evaluate(el => (el as HTMLElement).style.setProperty("--mtrl-drawer-selected-label-weight", "500"));
    const override = await selected.evaluate(el => getComputedStyle(el).fontWeight);
    const unselected = await rest.evaluate(el => getComputedStyle(el).fontWeight);
    console.log(`${browserName} ${id}: selected ${weight}, override ${override}, unselected ${unselected}`);
    if (weight !== "700" || override !== "500" || unselected !== "500") failures.push(`${browserName} ${id}`);
  }
  assert.deepEqual(failures, [], "Selected label defaults to LabelLargeProminent (700) and the override applies only to the selected label");
});
