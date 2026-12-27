import assert from "node:assert/strict";
import { resolve, sep } from "node:path";
import { settle } from "../scripts/browser-settle";
import { engines, test, type Page } from "./fixtures";

engines("chromium", "firefox", "webkit");
test.use({
  contextOptions: {
    forcedColors: "active",
    colorScheme: "light",
    reducedMotion: "reduce",
    viewport: { width: 640, height: 480 },
  },
});

const dist = resolve(process.env.FORCED_COLORS_DIST ?? resolve(import.meta.dir, "../dist"));
let server: ReturnType<typeof Bun.serve> | undefined;

test.beforeAll(async () => {
  assert(await Bun.file(resolve(dist, "styles.css")).exists(), "run bun run build first");
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname === "/") {
        return new Response(`<!doctype html><html data-theme="baseline"><meta charset="utf-8">
          <link rel="stylesheet" href="/dist/styles.css">
          <style>
            body { margin: 24px; background: Canvas; }
            main { display: flex; flex-direction: column; gap: 24px; align-items: flex-start; }
          </style>
          <button id="before">Before</button><main></main>`,
          { headers: { "Content-Type": "text/html" } });
      }
      const file = Bun.file(resolve(dist, pathname.slice("/dist/".length)));
      if (pathname.startsWith("/dist/") && file.name?.startsWith(dist + sep) && await file.exists()) {
        return new Response(file);
      }
      return new Response(null, { status: 404 });
    },
  });
});

test.afterAll(() => {
  server?.stop(true);
});

async function mountControls(page: Page) {
  await page.goto(server!.url.href);
  await page.evaluate(async () => {
    const mtrl = await import("/dist/index.js") as typeof import("../src/index");
    const stage = document.querySelector("main")!;
    const btn = mtrl.createButton({ variant: "filled", text: "Save" });
    btn.element.id = "btn";
    const chip = mtrl.createFilterChip({ text: "Filter", selected: true });
    chip.element.id = "chip";
    const tf = mtrl.createTextField({ variant: "filled", label: "Name" });
    tf.element.id = "tf";
    stage.append(btn.element, chip.element, tf.element);
  });
  assert(await page.evaluate(() => matchMedia("(forced-colors: active)").matches), "forced colours active");
  await settle(page);
}

async function sampleBox(page: Page, selector: string) {
  const box = await page.locator(selector).boundingBox();
  assert(box, `missing ${selector}`);
  // Include 4px margin around box to capture outer focus rings and edges
  const clip = {
    x: Math.max(0, Math.floor(box.x - 4)),
    y: Math.max(0, Math.floor(box.y - 4)),
    width: Math.ceil(box.width + 8),
    height: Math.ceil(box.height + 8),
  };
  return (await page.screenshot({ clip, animations: "disabled" })).toString("base64");
}

test("filled button, chip, and text-field keep hover, focus, and press in forced colours", async ({ page, browserName }) => {
  const failures: string[] = [];
  const check = (ok: boolean, msg: string) => { if (!ok) failures.push(msg); };

  await mountControls(page);

  // 1. Filled button: rest, hover, focus-visible, pressed
  const btnRest = await sampleBox(page, "#btn");
  await page.locator("#btn").hover();
  await settle(page);
  const btnHover = await sampleBox(page, "#btn");
  check(btnHover !== btnRest, `${browserName}: filled button hover is indistinguishable from rest in forced-colors`);

  await page.mouse.move(0, 0);
  await page.locator("#before").focus();
  await page.keyboard.press(browserName === "webkit" ? "Alt+Tab" : "Tab");
  await settle(page);
  const btnFocus = await sampleBox(page, "#btn");
  check(btnFocus !== btnRest, `${browserName}: filled button focus is indistinguishable from rest in forced-colors`);

  await page.mouse.move(0, 0);
  await page.locator("#btn").evaluate(el => (el as HTMLElement).blur());
  await settle(page);
  const btnBox = (await page.locator("#btn").boundingBox())!;
  await page.mouse.move(btnBox.x + btnBox.width / 2, btnBox.y + btnBox.height / 2);
  await page.mouse.down();
  await settle(page);
  const btnPressed = await sampleBox(page, "#btn");
  await page.mouse.up();
  check(btnPressed !== btnHover && btnPressed !== btnRest, `${browserName}: filled button pressed is indistinguishable from hover/rest in forced-colors`);

  // 2. Filled/selected chip: rest, hover, focus-visible, pressed
  await page.mouse.move(0, 0);
  await settle(page);
  const chipRest = await sampleBox(page, "#chip");
  await page.locator("#chip").hover();
  await settle(page);
  const chipHover = await sampleBox(page, "#chip");
  check(chipHover !== chipRest, `${browserName}: filled chip hover is indistinguishable from rest in forced-colors`);

  await page.mouse.move(0, 0);
  await page.locator("#btn").focus();
  await page.keyboard.press(browserName === "webkit" ? "Alt+Tab" : "Tab");
  await settle(page);
  const chipFocus = await sampleBox(page, "#chip");
  check(chipFocus !== chipRest, `${browserName}: filled chip focus is indistinguishable from rest in forced-colors`);

  await page.mouse.move(0, 0);
  await page.locator("#chip").evaluate(el => { (el.querySelector("button, [tabindex]") as HTMLElement | null)?.blur(); (el as HTMLElement).blur(); });
  await settle(page);
  const chipBox = (await page.locator("#chip").boundingBox())!;
  await page.mouse.move(chipBox.x + chipBox.width / 2, chipBox.y + chipBox.height / 2);
  await page.mouse.down();
  await settle(page);
  const chipPressed = await sampleBox(page, "#chip");
  await page.mouse.up();
  check(chipPressed !== chipHover && chipPressed !== chipRest, `${browserName}: filled chip pressed is indistinguishable from hover/rest in forced-colors`);

  // 3. Filled text-field: rest, hover, focus-visible, pressed
  await page.mouse.move(0, 0);
  await settle(page);
  const tfRest = await sampleBox(page, "#tf");
  await page.locator("#tf .mtrl-text-field__field").hover();
  await settle(page);
  const tfHover = await sampleBox(page, "#tf");
  check(tfHover !== tfRest, `${browserName}: filled text-field hover is indistinguishable from rest in forced-colors`);

  await page.mouse.move(0, 0);
  await page.locator("#tf input").focus();
  await settle(page);
  const tfFocus = await sampleBox(page, "#tf");
  check(tfFocus !== tfRest, `${browserName}: filled text-field focus is indistinguishable from rest in forced-colors`);

  await page.mouse.move(0, 0);
  await page.locator("#tf input").evaluate(el => (el as HTMLElement).blur());
  await settle(page);
  const tfBox = (await page.locator("#tf .mtrl-text-field__field").boundingBox())!;
  await page.mouse.move(tfBox.x + tfBox.width / 2, tfBox.y + tfBox.height / 2);
  await page.mouse.down();
  await settle(page);
  const tfPressed = await sampleBox(page, "#tf");
  await page.mouse.up();
  check(tfPressed !== tfFocus && tfPressed !== tfHover && tfPressed !== tfRest, `${browserName}: filled text-field pressed is indistinguishable from focus/hover/rest in forced-colors`);

  assert.deepEqual(failures, [], failures.join("\n"));
});
