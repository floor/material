import assert from "node:assert/strict";
import { engines, test, type Page } from "./fixtures";

engines("chromium", "firefox", "webkit");

const fixtures = [
  { component: "bottom-sheet", opacity: 0.32 },
  { component: "side-sheet", opacity: 0.32 },
  { component: "drawer", opacity: 0.4 },
  { component: "navigation-rail", opacity: 0.32 },
  { component: "search", opacity: 0.32 },
] as const;
type Component = typeof fixtures[number]["component"];

let server: ReturnType<typeof Bun.serve>;

test.beforeAll(() => {
  server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const { pathname } = new URL(request.url);
      if (pathname.startsWith("/dist/")) return new Response(Bun.file("." + pathname));
      return new Response(
        '<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/dist/styles.css"><button id="opener">Open</button>',
        { headers: { "content-type": "text/html" } },
      );
    },
  });
});

test.afterAll(() => server.stop(true));

async function observe(page: Page, component: Component, backdropSelector?: string) {
  await page.goto(server.url.href);
  if (backdropSelector) await page.addStyleTag({ content: `${backdropSelector}::backdrop { background: red; }` });
  return page.evaluate(async component => {
    const { default: create } = await import(location.origin + `/dist/components/${component}/index.js`);
    const rail = component === "navigation-rail";
    const search = component === "search";
    const items = [{ id: "one", label: "One", icon: "<span>⌂</span>" }];
    const config = rail ? { layout: "modal", items }
      : search ? { variant: "divided", viewMode: "docked", suggestions: ["One"], collapseOnBlur: false }
      : component === "drawer" ? { variant: "modal", layer: "top", items }
      : { variant: "modal", layer: "top", content: "Sheet" };
    const factory = create(config);
    document.body.append(factory.element);
    const surface: HTMLElement = factory.element.matches("dialog") ? factory.element : factory.element.querySelector("dialog");
    const opener = document.getElementById("opener")!;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const pixels = canvas.getContext("2d", { willReadFrequently: true })!;
    const nextFrame = () => new Promise<number>(resolve => requestAnimationFrame(resolve));
    const position = () => {
      const { x, y, width, height } = surface.getBoundingClientRect();
      return [x, y, width, height];
    };
    const barBefore = search ? position() : null;
    opener.focus();
    const open = () => search || rail ? factory.expand() : factory.open();
    const close = () => search || rail ? factory.collapse() : factory.close();
    let closes = 0;
    factory.on(search || rail ? "collapse" : "close", () => { closes++; });

    function sample(elapsed: number) {
      const scrim = search ? factory.element.querySelector("[data-search-scrim]") ?? surface : surface;
      const overlay = getComputedStyle(scrim).getPropertyValue("overlay");
      const backdrop = getComputedStyle(scrim, "::backdrop");
      pixels.clearRect(0, 0, 1, 1);
      pixels.fillStyle = backdrop.backgroundColor;
      pixels.fillRect(0, 0, 1, 1);
      const [red, green, blue, alphaByte] = pixels.getImageData(0, 0, 1, 1).data;
      const painted = overlay ? overlay === "auto" : scrim.matches(":modal, :popover-open");
      return {
        elapsed: Math.round(elapsed),
        alpha: painted ? alphaByte! / 255 * Math.min(Number(backdrop.opacity), 1) : 0,
        color: [red, green, blue],
        overlay,
        shown: surface.matches(":modal, :popover-open"),
        openerFocused: document.activeElement === opener,
      };
    }

    function findScrimTransitions(scrim: HTMLElement) {
      const root = scrim.getRootNode() as Document | ShadowRoot;
      const animations = root.getAnimations().filter(animation =>
        (animation.effect as KeyframeEffect | null)?.target === scrim);
      // Chromium and Firefox report "::backdrop"; WebKit reports "" (vs null for element transitions).
      const backdrop = animations.find(animation => {
        const effect = animation.effect as KeyframeEffect | null;
        const pseudo = effect?.pseudoElement;
        return (animation as CSSTransition).transitionProperty === "opacity"
          && (pseudo === "::backdrop" || pseudo === "");
      });
      return { animations, backdrop };
    }

    async function record(action: () => void) {
      await nextFrame();
      action();
      const samples = [sample(0)];
      const scrim = search ? factory.element.querySelector("[data-search-scrim]") ?? surface : surface;
      const { animations, backdrop } = findScrimTransitions(scrim);
      if (backdrop) {
        const duration = Number(backdrop.effect?.getTiming().duration ?? 0);
        for (const animation of animations) animation.pause();
        if (duration > 0) {
          for (const fraction of [0.15, 0.5, 0.8]) {
            const at = duration * fraction;
            for (const animation of animations) animation.currentTime = at;
            samples.push(sample(at));
          }
        }
        for (const animation of animations) animation.finish();
        samples.push(sample(duration));
      } else {
        for (const animation of animations) animation.finish();
        samples.push(sample(0));
      }
      return samples;
    }
    const opened = await record(open);
    let barOnClose: number[] | null = null;
    const closed = await record(() => {
      close();
      if (search) barOnClose = position();
    });
    const scrim: HTMLElement | null = search ? factory.element.querySelector("[data-search-scrim]") : null;
    const barAfter = search ? position() : null;
    const closedOnce = closes === 1;
    open();
    await nextFrame();
    close();
    await nextFrame();
    open();
    await nextFrame();
    const reopened = sample(0).shown;
    let reusedAndRemoved = false;
    if (scrim) {
      close();
      const reused = factory.element.querySelectorAll("[data-search-scrim]").length === 1
        && factory.element.querySelector("[data-search-scrim]") === scrim;
      factory.destroy();
      reusedAndRemoved = reused && scrim.parentNode === null && !scrim.matches(":popover-open");
    }
    return {
      opened, closed, closedOnce, reopened, barBefore, barOnClose, barAfter,
      retainsTopLayer: CSS.supports("overlay", "auto"), reusedAndRemoved,
    };
  }, component);
}

test("native modal scrims fade without delaying close or reopening", async ({ page }) => {
  const failures: string[] = [];
  for (const reducedMotion of ["no-preference", "reduce"] as const) {
    await page.emulateMedia({ reducedMotion });
    for (const { component, opacity } of fixtures) {
      const run = await observe(page, component);
      const name = `${component} ${reducedMotion}`;
      const open = run.opened[0]!;
      const settled = run.opened.at(-1)!;
      const close = run.closed[0]!;
      const faded = run.closed.at(-1)!;
      const near = (a: number, b: number) => Math.abs(a - b) <= 0.01;
      const intermediate = (samples: typeof run.opened) => samples.some(frame =>
        frame.alpha > 0.03 && frame.alpha < opacity - 0.03);
      console.log("Native scrim", name, JSON.stringify({
        opened: [open, run.opened[Math.floor(run.opened.length / 2)], settled],
        closed: [close, run.closed[Math.floor(run.closed.length / 2)], faded],
      }));
      if (!open.shown || !near(settled.alpha, opacity)) failures.push(`${name}: no configured scrim`);
      if (reducedMotion === "no-preference") {
        if (!near(open.alpha, 0) || !intermediate(run.opened)) failures.push(`${name}: did not fade in`);
        if (run.retainsTopLayer && (!intermediate(run.closed) || !near(faded.alpha, 0))) failures.push(`${name}: did not fade out`);
      } else if (intermediate(run.opened) || (run.retainsTopLayer && run.closed.some(frame => frame.overlay === "auto"))) {
        failures.push(`${name}: scrim animated with reduced motion`);
      }
      if (close.shown || faded.shown || !run.closedOnce || !run.reopened) failures.push(`${name}: changed close lifecycle`);
      if (component === "navigation-rail" && !close.openerFocused) failures.push(`${name}: did not restore opener focus`);
      if (component === "search" && !run.reusedAndRemoved) failures.push(`${name}: did not reuse and destroy its scrim`);
      for (const box of [run.barOnClose, run.barAfter]) {
        if (run.barBefore && box && run.barBefore.some((value, i) => Math.abs(value - box[i]!) > 0.5)) {
          failures.push(`${name}: collapsed bar did not return to its original box`);
        }
      }
    }
  }
  assert.deepEqual(failures, []);
});

test("author backdrop colors survive the native scrim fade", async ({ page }) => {
  const cases = [
    { component: "bottom-sheet", selector: "dialog.mtrl-bottom-sheet" },
    { component: "side-sheet", selector: "dialog.mtrl-side-sheet" },
    { component: "drawer", selector: "dialog.mtrl-drawer" },
    { component: "navigation-rail", selector: ".mtrl-navigation-rail--modal" },
    { component: "search", selector: ".mtrl-search [data-search-scrim]" },
  ] as const;
  for (const { component, selector } of cases) {
    const run = await observe(page, component, selector);
    const settled = run.opened.at(-1)!;
    assert.deepEqual(settled.color, [255, 0, 0], `${component}: the author color wins`);
    assert.equal(settled.alpha, 1);
    const phases = run.retainsTopLayer ? [run.opened, run.closed] : [run.opened];
    for (const phase of phases) {
      const fading = phase.filter(frame => frame.alpha > 0.1 && frame.alpha < 0.9);
      assert(fading.length > 0, `${component}: the author color fades`);
      for (const frame of fading) assert.deepEqual(frame.color, [255, 0, 0]);
    }
  }
});
