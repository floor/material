import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import { baseStyles, componentStyles, resolveStyleDependencies } from "../scripts/style-manifest";
import { engines, test, type Page } from "./fixtures";

// The input time picker's dialog below 600px (#1455): the dialog keeps the
// time-picker layout at every width — its own width between the 280px
// minimum and the 328px maximum, the extra-large radius, centered margins —
// instead of the square full-width box the old sub-600 rule forced. The
// spec page gives the input dialog 24dp padding and a dynamic size with no
// sub-600 full-width rule (read 2026-12-27); the compact full-screen dialog
// the guidance permits is a distinct variant.
engines("chromium", "firefox", "webkit");
test.describe.configure({ timeout: 20_000 });

type Lab = Window & { ready: boolean; open: () => void };

let server: ReturnType<typeof Bun.serve>;

test.beforeAll(async () => {
  const entry = resolve("timepicker-small-viewport-fixture.ts");
  const script = await Bun.build({
    entrypoints: [entry],
    target: "browser",
    plugins: [{
      name: "timepicker-small-viewport-fixture",
      setup(build) {
        build.onResolve({ filter: /timepicker-small-viewport-fixture\.ts$/ }, () => ({ path: entry }));
        build.onLoad({ filter: /timepicker-small-viewport-fixture\.ts$/ }, () => ({
          loader: "ts",
          contents: `
            import createTimePicker from "./src/components/timepicker/index";
            const picker = createTimePicker({ type: "input", value: "09:30", format: "12h" });
            document.body.append(picker.element);
            (window as typeof Lab).open = () => picker.open();
            (window as typeof Lab).ready = true;
          `,
        }));
      },
    }],
  });
  assert(script.success, String(script.logs));
  const module = await script.outputs[0]!.text();
  const components = resolveStyleDependencies(["timepicker"]);
  const sheets = [...baseStyles, ...components.map(name => componentStyles[name]!.source)];
  const css = compileString(sheets.map(path => `@use "${path}";`).join("\n"), {
    loadPaths: [resolve("src/styles")], logger: Logger.silent,
  }).css;
  server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(request) {
    const path = new URL(request.url).pathname;
    if (path === "/fixture.js") return new Response(module, { headers: { "content-type": "text/javascript" } });
    if (path === "/fixture.css") return new Response(css, { headers: { "content-type": "text/css" } });
    return new Response(`<!doctype html><html lang="en" data-theme="baseline"><head>
      <link rel="stylesheet" href="/fixture.css"></head>
      <body><script type="module" src="/fixture.js"></script></body></html>`, { headers: { "content-type": "text/html" } });
  } });
});
test.afterAll(() => server?.stop());

const visit = async (page: Page, width: number) => {
  await page.setViewportSize({ width, height: 640 });
  await page.goto(server.url.href);
  await page.waitForFunction(() => (window as unknown as Lab).ready);
  await page.evaluate(() => (window as unknown as Lab).open());
  await page.waitForTimeout(400);
};

const dialogBox = (page: Page) => page.evaluate(() => {
  const dialog = document.querySelector<HTMLElement>(".mtrl-time-picker__dialog")!;
  const s = getComputedStyle(dialog);
  const rect = dialog.getBoundingClientRect();
  return { width: rect.width, left: rect.left, radius: s.borderTopLeftRadius };
});

test("below 600px the dialog keeps the time-picker layout, not a full-width square", async ({ page }) => {
  await visit(page, 480);
  const at480 = await dialogBox(page);
  assert.ok(at480.width < 456, `at 480px the dialog must not take the full width, got ${at480.width}px`);
  assert.ok(at480.width <= 328, `at 480px the dialog stays within the 328px maximum, got ${at480.width}px`);
  assert.equal(at480.radius, "28px", `at 480px the dialog keeps its extra-large radius, got ${at480.radius}`);
  assert.ok(at480.left > 0, `at 480px the dialog is centered with margins, left ${at480.left}px`);
});

test("from 280px upward the current minimum width still holds", async ({ page }) => {
  await visit(page, 320);
  const at320 = await dialogBox(page);
  assert.ok(at320.width >= 280, `at 320px the 280px minimum still holds, got ${at320.width}px`);
  assert.equal(at320.radius, "28px", `at 320px the dialog keeps its extra-large radius, got ${at320.radius}`);
});

test("above 600px the dialog layout is unchanged", async ({ page }) => {
  await visit(page, 640);
  const at640 = await dialogBox(page);
  assert.ok(at640.width <= 328, `at 640px the dialog stays within the 328px maximum, got ${at640.width}px`);
  assert.equal(at640.radius, "28px", `at 640px the dialog keeps its extra-large radius, got ${at640.radius}`);
  assert.ok(at640.left > 0, `at 640px the dialog is centered with margins, left ${at640.left}px`);
});
