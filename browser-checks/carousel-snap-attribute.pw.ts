/**
 * Exercise the windowed carousel's release with each element adapter.
 *
 * Converted from scripts/check-carousel-snap-attribute.ts: its loop over
 * Chromium, Firefox and WebKit is gone, and each project runs the body once.
 * Its build and its server start in `beforeAll`; the server stops in
 * `afterAll`. The script failed by setting `process.exitCode`; the test
 * throws its list of failures.
 */
import assert from "node:assert/strict";
import { compile } from "svelte/compiler";
import type { CarouselElement } from "../src/elements/carousel";
import { engines, test, type Page } from "./fixtures";

let server: ReturnType<typeof Bun.serve>;

engines("chromium", "firefox", "webkit");

test.use({ plainChromium: true });

test.beforeAll(async () => {
  const entry = await Bun.build({
    entrypoints: ["scripts/fixtures/carousel-snap-client.ts"],
    target: "browser",
    plugins: [{ name: "carousel-fixture", setup(build) {
      build.onLoad({ filter: /\.svelte$/ }, async ({ path }) => ({
        contents: compile(await Bun.file(path).text(), { filename: path, generate: "client" }).js.code,
        loader: "js",
      }));
      build.onLoad({ filter: /\/carousel\/engine\/windowed\.js$/ }, async ({ path }) => {
        const original = await Bun.file(path).text();
        // Observe the actual position even when the nearest selected slide is the
        // same as it would be after snapping. Leave release and drawing alone.
        const anchor = "return Object.assign(component, {";
        assert.equal(original.split(anchor).length, 2);
        const snapshot = `window.snapPosition = () => ({
  position: core.position(),
  nearest: layout?.stops.nearest(core.position()),
  moving: core.moving(),
  bounded: !!layout?.stops.bounds,
});
${anchor}`;
        return { contents: original.replace(anchor, snapshot), loader: "js" };
      });
    } }],
  });
  assert.ok(entry.success, String(entry.logs));
  const client = await entry.outputs[0]!.text();
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const path = new URL(request.url).pathname;
      if (path === "/client.js") return new Response(client, { headers: { "content-type": "text/javascript" } });
      if (path === "/styles.css") return new Response(Bun.file("dist/styles.css"));
      return new Response(`<!doctype html><meta charset="utf-8"><html data-theme="baseline">
      <link rel="stylesheet" href="/styles.css"><style>#mount{width:760px}m-carousel{height:240px}</style>
      <main id="mount"></main><script type="module" src="/client.js"></script>`, {
        headers: { "content-type": "text/html" },
      });
    },
  });
});

test.afterAll(() => {
  server.stop(true);
});

type Surface = "element" | "react" | "vue" | "solid" | "svelte";
interface Settings { snap?: boolean; noSnap?: boolean; loop?: boolean; variant?: string }
interface Position { position: number; nearest: number; moving: boolean; bounded: boolean }
interface Fixture {
  mountCarousel: (surface: Surface, settings: Settings) => void;
  snapPosition: () => Position;
}

const mount = async (page: Page, surface: Surface, settings: Settings) => {
  await page.evaluate(({ surface, settings }) => (window as unknown as Fixture).mountCarousel(surface, settings), { surface, settings });
  await page.locator(".mtrl-carousel__scroller .mtrl-carousel__item >> visible=true").first().waitFor();
  await page.waitForFunction(() => {
    const state = (window as unknown as Fixture).snapPosition?.();
    return state && Number.isFinite(state.nearest) && !state.moving;
  });
};

const flick = (page: Page) => page.locator(".mtrl-carousel__scroller").evaluate(strip => {
  const box = strip.getBoundingClientRect();
  const fire = (type: string, index: number) => {
    const event = new PointerEvent(type, {
      bubbles: true, cancelable: true, composed: true, pointerId: 17,
      isPrimary: true, pointerType: "mouse", button: type === "pointermove" ? -1 : 0,
      buttons: type === "pointerup" ? 0 : 1,
      clientX: box.left + box.width * 0.75 - index * 19,
      clientY: box.top + box.height / 2,
    });
    Object.defineProperty(event, "timeStamp", { value: 1000 + index * 16 });
    strip.dispatchEvent(event);
  };
  fire("pointerdown", 0);
  for (let i = 1; i <= 8; i++) fire("pointermove", i);
  const release = (window as unknown as Fixture).snapPosition().position;
  fire("pointerup", 8);
  return release;
});

const cases: Array<[string, Settings, boolean]> = [
  ["default", {}, true],
  ["no-snap", { noSnap: true }, false],
  ["snap=false", { snap: false }, false],
  ["no-snap wins", { noSnap: true, snap: true }, false],
  ["uncontained default", { variant: "uncontained" }, false],
  ["uncontained snap=true", { variant: "uncontained", snap: true }, true],
];
test.use({ contextOptions: { reducedMotion: "no-preference" } });

test("carousel snap attribute", async ({ page, browserName }) => {
  let passed = 0;
  const failures: string[] = [];
  page.setDefaultTimeout(7500);
  await page.goto(server.url.href);
  await page.waitForFunction(() => typeof (window as unknown as Fixture).mountCarousel === "function", null, { timeout: 7500 });
  const read = () => page.evaluate(() => (window as unknown as Fixture).snapPosition());
  const settledFlick = async () => {
    const start = await read();
    const released = await flick(page);
    assert.ok(released - start.position > 100, "flick moves the carousel");
    await page.waitForFunction(() => !(window as unknown as Fixture).snapPosition().moving);
    return { released, ...(await read()) };
  };
  for (const surface of ["element", "react", "vue", "solid", "svelte"] as const) {
    const check = async (label: string, run: () => Promise<void>) => {
      try { await run(); passed++; }
      catch (error) { failures.push(`${browserName} ${surface} ${label}: ${(error as Error).message}`); }
    };
    for (const [label, settings, snap] of cases) await check(label, async () => {
      await mount(page, surface, settings);
      const { position, nearest, released } = await settledFlick();
      console.log(`${browserName} ${surface} ${label}: final ${position.toFixed(2)}, nearest ${nearest.toFixed(2)}`);
      if (snap) assert.ok(Math.abs(position - nearest) < 0.1, "lands on a stop");
      else {
        assert.ok(position - released > 40, "coasts past the release position");
        assert.ok(Math.abs(position - nearest) > 5, "settles between stops");
      }
    });
    await check("loop still reaches the engine", async () => {
      await mount(page, surface, { loop: true });
      assert.equal(await page.locator("m-carousel").getAttribute("loop"), "");
      assert.equal((await read()).bounded, false);
    });
    if (surface === "element") await check("removing no-snap rebuilds at the selected index and restores snapping", async () => {
      await mount(page, surface, { noSnap: true });
      const coast = await settledFlick();
      assert.ok(coast.position - coast.released > 40, "coasts before removal");
      assert.ok(Math.abs(coast.position - coast.nearest) > 5, "settles between stops before removal");
      const kept = await page.locator("m-carousel").evaluate(raw => {
        const host = raw as CarouselElement;
        const previous = host.component;
        const index = host.index;
        host.removeAttribute("no-snap");
        return { index, after: host.index, rebuilt: host.component !== previous };
      });
      assert.equal(kept.rebuilt, true);
      assert.equal(kept.after, kept.index);
      await page.locator(".mtrl-carousel__scroller .mtrl-carousel__item >> visible=true").first().waitFor();
      const snapped = await settledFlick();
      assert.ok(Math.abs(snapped.position - snapped.nearest) < 0.1, "lands on a stop after removal");
      console.log(`${browserName} element removal: index ${kept.index} retained, final ${snapped.position.toFixed(2)}, nearest ${snapped.nearest.toFixed(2)}`);
    });
  }

  console.log(`${passed}/${passed + failures.length} carousel snap attribute cases passed`);
  for (const failure of failures) console.error(failure);
  if (failures.length) throw new Error(failures.join("\n"));
});
