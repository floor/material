/**
 * An opted-in icon-button tooltip loads lazily, follows keyboard focus,
 * dismisses on Escape and lets clicks through to a neighbour, in Chromium and
 * WebKit.
 *
 * Converted from scripts/check-icon-button-tooltip.ts: `check` and
 * `bundleEntry` are unchanged; the body of `startCase` before its browser runs
 * is the `beforeAll`, and each engine's run is the test. The script ran both
 * engines at once and gathered their failures; each project runs one.
 */
import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import * as sass from "sass";
import { engines, test, type Page } from "./fixtures";

const check = async (page: Page, engine: string, url: string) => {
  const requests: string[] = [];
  page.on("request", request => { if (request.resourceType() === "script") requests.push(new URL(request.url()).pathname); });
  await page.goto(url);
  const anchor = page.getByRole("button", { name: "Save" });
  const neighbor = page.getByRole("button", { name: "Neighbor" });
  const tooltip = page.locator(".mtrl-tooltip");
  const visible = page.locator(".mtrl-tooltip--visible");
  await anchor.waitFor();
  assert.equal(await tooltip.count(), 0, `${engine}: opt-in must be lazy`);
  const initialRequests = requests.length;
  await page.keyboard.press("Tab");
  await visible.waitFor({ timeout: 2_500 }).catch(() => {
    throw new Error(`${engine}: keyboard focus did not show an opted-in icon-button tooltip`);
  });
  assert.equal(await visible.textContent(), "Save");
  assert.ok(requests.length > initialRequests, `${engine}: first focus must load the deferred tooltip module`);
  assert.equal(await anchor.evaluate(el => el === document.activeElement), true);
  assert.equal(await anchor.getAttribute("aria-describedby"), "hint");
  assert.equal(await visible.getAttribute("aria-hidden"), "true");
  assert.equal(await visible.getAttribute("aria-live"), null);
  await page.keyboard.press("Escape");
  await visible.waitFor({ state: "detached" });
  assert.equal(await anchor.evaluate(el => el === document.activeElement), true);
  await page.keyboard.press("Tab");
  await anchor.hover();
  await visible.waitFor();
  // Place a real control under the tooltip. The pointer can hover the
  // tooltip's painted area without the tooltip taking the neighbour's click.
  const box = (await visible.boundingBox())!;
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await neighbor.evaluate((el, point) => {
    el.style.left = `${point.x - 20}px`;
    el.style.top = `${point.y - 12}px`;
  }, point);
  await page.mouse.move(point.x, point.y);
  await page.waitForTimeout(1_650);
  assert.equal(await visible.count(), 1, `${engine}: tooltip should stay visible under the pointer`);
  await page.mouse.click(point.x, point.y);
  assert.equal(await neighbor.getAttribute("data-clicked"), "true");
  console.log(`${engine}: lazy icon-button tooltip follows focus, dismisses on Escape, and passes through neighbor clicks.`);
};

const bundleEntry = async () => {
  const outdir = await mkdtemp(join(tmpdir(), "mtrl-icon-button-tooltip-"));
  try {
    const build = await Bun.build({
      entrypoints: ["icon-button-tooltip-entry.ts"],
      outdir,
      target: "browser",
      format: "esm",
      splitting: true,
      plugins: [{
        name: "icon-button-tooltip",
        setup(plugin) {
          plugin.onResolve({ filter: /^icon-button-tooltip-entry\.ts$/ }, () => ({ path: "icon-button-tooltip-entry.ts", namespace: "virtual" }));
          plugin.onLoad({ filter: /.*/, namespace: "virtual" }, () => ({
            contents: `
              import createIconButton from ${JSON.stringify(resolve("src/components/icon-button/icon-button.ts"))};
              const button = createIconButton({ ariaLabel: "Save", tooltip: true });
              button.element.setAttribute("aria-describedby", "hint");
              document.querySelector("main").prepend(button.element);
              const next = document.getElementById("neighbor");
              next.addEventListener("click", () => { next.dataset.clicked = "true"; });
            `,
            loader: "ts",
          }));
        },
      }],
    });
    assert(build.success, String(build.logs));
    const scripts = new Map<string, string>(await Promise.all(build.outputs.map(async chunk => [`/${chunk.path.split("/").pop()}`, await chunk.text()] as const)));
    const entry = build.outputs.find(chunk => chunk.kind === "entry-point");
    assert(entry);
    return { scripts, entryPath: entry.path.split("/").pop() };
  } finally {
    await rm(outdir, { recursive: true, force: true });
  }
};

engines("chromium", "webkit");
test.use({ contextOptions: { reducedMotion: "reduce" } });

let server: ReturnType<typeof Bun.serve>;

test.beforeAll(async () => {
  const css = sass.compileString('@use "components/icon-button"; @use "components/tooltip";', {
    loadPaths: [resolve("src/styles")], logger: sass.Logger.silent,
  }).css;
  const { scripts, entryPath } = await bundleEntry();
  const html = `<!doctype html><meta charset="utf-8"><style>${css}
    main { padding: 120px; }
    #neighbor { position: fixed; top: 300px; left: 300px; width: 40px; height: 24px; }
  </style><main><span hidden id="hint">Saves changes to this file.</span>
  <button id="neighbor" aria-label="Neighbor"></button></main>
  <script type="module" src="/${entryPath}"></script>`;
  server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
    const path = new URL(request.url).pathname;
    const script = scripts.get(path);
    if (script) return new Response(script, { headers: { "Content-Type": "text/javascript" } });
    if (path === "/") return new Response(html, { headers: { "Content-Type": "text/html" } });
    return new Response(null, { status: 404 });
  } });
});

test.afterAll(() => {
  server.stop(true);
});

test("icon-button tooltip", async ({ page, browserName: engine }) => {
  await check(page, engine, server.url.href);
});
