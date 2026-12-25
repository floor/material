import assert from "node:assert/strict";
import { engines, test, type Page } from "./fixtures";

engines("chromium", "firefox", "webkit");

type Surface = "factory" | "element";
type Fixture = {
  component: "timepicker" | "datepicker" | "dialog";
  surface: Surface;
  animation?: "reduced" | "disabled";
};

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

async function measure(page: Page, fixture: Fixture) {
  await page.emulateMedia({ reducedMotion: fixture.animation === "reduced" ? "reduce" : "no-preference" });
  await page.goto(server.url.href);
  return page.evaluate(async ({ component, surface, animation }) => {
    let dialog: HTMLDialogElement;
    let open: () => void;
    let close: () => void;
    let closes = 0;
    if (surface === "factory") {
      const { default: create } = await import(location.origin + `/dist/components/${component}/index.js`);
      const options = component === "timepicker" ? { value: "10:30" }
        : component === "datepicker" ? { variant: "modal", value: "2026-12-25", animate: animation !== "disabled" }
        : { layer: "top", title: "Dialog", content: "Dialog content", buttons: [{ text: "Done" }] };
      const factory = create(options);
      document.body.append(factory.element);
      dialog = factory.element.matches("dialog") ? factory.element : factory.element.querySelector("dialog");
      open = () => factory.open();
      close = () => factory.close();
      factory.on("close", () => { closes++; });
    } else {
      const elements = await import(location.origin + "/dist/elements/index.js");
      await import(location.origin + "/dist/elements/css/index.js");
      if (component === "timepicker") elements.defineTimepicker();
      else if (component === "datepicker") elements.defineDatepicker();
      else elements.defineDialog();
      const host = document.createElement(`m-${component}`) as HTMLElement & { show(): void; close(): void };
      if (component === "timepicker") host.setAttribute("value", "10:30");
      if (component === "datepicker") {
        host.setAttribute("variant", "modal");
        host.setAttribute("value", "2026-12-25");
      }
      if (component === "dialog") host.setAttribute("headline", "Dialog");
      document.body.append(host);
      dialog = host.shadowRoot!.querySelector("dialog")!;
      open = () => host.show();
      close = () => host.close();
      host.addEventListener("close", () => { closes++; });
    }

    const opener = document.getElementById("opener")!;
    const nextFrame = () => new Promise<number>(resolve => requestAnimationFrame(resolve));
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1;
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    function sample(elapsed: number) {
      const backdrop = getComputedStyle(dialog, "::backdrop");
      const face = getComputedStyle(dialog);
      context.clearRect(0, 0, 1, 1);
      context.fillStyle = backdrop.backgroundColor;
      context.fillRect(0, 0, 1, 1);
      const alphaByte = context.getImageData(0, 0, 1, 1).data[3]!;
      const properties = backdrop.transitionProperty.split(", ");
      const durations = backdrop.transitionDuration.split(", ");
      const index = properties.indexOf("background-color");
      return {
        elapsed: Math.round(elapsed), alpha: alphaByte / 255, modal: dialog.matches(":modal"),
        display: face.display, opacity: Number(face.opacity), transform: face.transform,
        overlay: face.getPropertyValue("overlay"), focusReturned: document.activeElement === opener,
        duration: index === -1 ? "0s" : durations[index % durations.length],
      };
    }
    async function record(action: () => void, duration: number) {
      await nextFrame();
      const start = performance.now();
      action();
      const frames = [sample(0)];
      while (frames.at(-1)!.elapsed < duration) {
        await nextFrame();
        frames.push(sample(performance.now() - start));
      }
      return frames;
    }

    opener.focus();
    const opened = await record(open, 560);
    const closed = await record(close, 210);
    const firstCloseEvents = closes;
    open();
    await nextFrame();
    close();
    await nextFrame();
    open();
    const reopened = await record(() => {}, 210);
    return { opened, closed, firstCloseEvents, reopened: reopened.every(frame => frame.modal), closes };
  }, fixture);
}

test("native picker scrims follow dialog timing and keep the close lifecycle", async ({ page }) => {
  const fixtures: Fixture[] = [
    { component: "dialog", surface: "factory" },
    { component: "dialog", surface: "element" },
    { component: "timepicker", surface: "factory" },
    { component: "timepicker", surface: "element" },
    { component: "datepicker", surface: "factory" },
    { component: "datepicker", surface: "element" },
    { component: "timepicker", surface: "factory", animation: "reduced" },
    { component: "datepicker", surface: "element", animation: "reduced" },
    { component: "datepicker", surface: "factory", animation: "disabled" },
  ];
  const failures: string[] = [];
  for (const fixture of fixtures) {
    const run = await measure(page, fixture);
    const name = `${fixture.component} ${fixture.surface} ${fixture.animation ?? "normal"}`;
    console.log("SCRIM_FRAMES", name, JSON.stringify(run));
    if (fixture.component === "dialog") continue;
    const open = run.opened[0]!;
    const settled = run.opened.at(-1)!;
    const shades = (frames: typeof run.opened) => frames.some(frame => frame.alpha > 0.06 && frame.alpha < 0.26);
    if (!open.modal || Math.abs(settled.alpha - 0.32) > 0.01) failures.push(`${name}: no modal scrim`);
    if (fixture.animation) {
      if (Math.abs(open.alpha - 0.32) > 0.01 || shades(run.opened) || shades(run.closed)) failures.push(`${name}: expected an instant scrim`);
    } else {
      if (open.alpha > 0.05 || open.duration !== "0.5s" || !shades(run.opened)) failures.push(`${name}: scrim did not fade in over 500 ms`);
      if (run.closed[0]!.duration !== "0.15s" || !shades(run.closed) || run.closed.at(-1)!.alpha > 0.03) {
        failures.push(`${name}: scrim did not fade out over 150 ms`);
      }
    }
    if (!run.closed[0]!.focusReturned || run.firstCloseEvents !== 1 || run.closes !== 2 || !run.reopened) {
      failures.push(`${name}: changed close lifecycle`);
    }
  }
  assert.deepEqual(failures, []);
});
