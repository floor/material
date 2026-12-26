import assert from "node:assert/strict";
import { engines, test, type Page } from "./fixtures";

engines("chromium", "firefox", "webkit");

type Surface = "factory" | "element";
type Fixture = {
  component: "timepicker" | "datepicker" | "dialog";
  surface: Surface;
  animation?: "reduced" | "disabled";
  customColor?: boolean;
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
  if (fixture.customColor) {
    const selector = fixture.component === "timepicker" ? ".mtrl-time-picker__dialog" : ".mtrl-datepicker__calendar";
    await page.addStyleTag({ content: `${selector}::backdrop { background: red; }` });
  }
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
    const anchor = opener.getBoundingClientRect();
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
      const [red, green, blue, alphaByte] = context.getImageData(0, 0, 1, 1).data;
      const properties = backdrop.transitionProperty.split(", ");
      const durations = backdrop.transitionDuration.split(", ");
      const index = properties.findIndex(property => property === "opacity" || property === "background-color");
      return {
        elapsed: Math.round(elapsed), alpha: alphaByte! / 255 * Number(backdrop.opacity), modal: dialog.matches(":modal"),
        color: [red, green, blue],
        display: face.display, opacity: Number(face.opacity), transform: face.transform,
        overlay: face.getPropertyValue("overlay"), focusReturned: document.activeElement === opener,
        openerReachable: document.elementFromPoint(anchor.x + anchor.width / 2, anchor.y + anchor.height / 2) === opener,
        interactivity: face.getPropertyValue("interactivity"),
        duration: index === -1 ? "0s" : durations[index % durations.length],
      };
    }
    function findDialogTransitions() {
      const root = dialog.getRootNode() as Document | ShadowRoot;
      const animations = root.getAnimations().filter(animation =>
        (animation.effect as KeyframeEffect | null)?.target === dialog);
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
      const frames = [sample(0)];
      const { animations, backdrop } = findDialogTransitions();
      if (backdrop) {
        const duration = Number(backdrop.effect?.getTiming().duration ?? 0);
        for (const animation of animations) animation.pause();
        if (duration > 0) {
          for (const fraction of [0.15, 0.5, 0.8]) {
            const at = duration * fraction;
            for (const animation of animations) animation.currentTime = at;
            frames.push(sample(at));
          }
        }
        for (const animation of animations) animation.finish();
        frames.push(sample(duration));
      } else {
        for (const animation of animations) animation.finish();
        frames.push(sample(0));
      }
      return frames;
    }

    opener.focus();
    const opened = await record(open);
    const closed = await record(close);
    const firstCloseEvents = closes;
    open();
    await nextFrame();
    close();
    await nextFrame();
    open();
    const reopened = await record(() => {});
    return {
      opened, closed, firstCloseEvents, reopened: reopened.every(frame => frame.modal), closes,
      retainsTopLayer: CSS.supports("overlay", "auto"), cssInert: CSS.supports("interactivity", "inert"),
    };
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
    { component: "timepicker", surface: "factory", customColor: true },
    { component: "datepicker", surface: "factory", customColor: true },
  ];
  const failures: string[] = [];
  for (const fixture of fixtures) {
    const run = await measure(page, fixture);
    const name = `${fixture.component} ${fixture.surface} ${fixture.customColor ? "custom color" : fixture.animation ?? "normal"}`;
    const summarize = (frames: typeof run.opened) => [frames[0], frames[Math.floor(frames.length / 2)], frames.at(-1)];
    console.log("Picker scrim", name, JSON.stringify({ open: summarize(run.opened), close: summarize(run.closed) }));
    if (fixture.component === "dialog") continue;
    const open = run.opened[0]!;
    const settled = run.opened.at(-1)!;
    const close = run.closed[0]!;
    const closed = run.closed.at(-1)!;
    const target = fixture.customColor ? 1 : 0.32;
    const shades = (frames: typeof run.opened) => frames.some(frame => frame.alpha > target * 0.2 && frame.alpha < target * 0.8);
    if (!open.modal || Math.abs(settled.alpha - target) > 0.01) failures.push(`${name}: no modal scrim`);
    if (fixture.customColor) {
      const visible = [...run.opened, ...run.closed].filter(frame => frame.alpha > 0.02);
      if (visible.some(({ color }) => color.join(",") !== "255,0,0")) failures.push(`${name}: author color was overridden`);
    }
    if (fixture.animation) {
      if (Math.abs(open.alpha - 0.32) > 0.01 || shades(run.opened) || shades(run.closed) || close.display !== "none") {
        failures.push(`${name}: expected an instant scrim`);
      }
    } else {
      if (open.alpha > 0.05 || open.duration !== "0.5s" || !shades(run.opened)) failures.push(`${name}: scrim did not fade in over 500 ms`);
      if (closed.alpha > 0.03 || closed.display !== "none" || close.duration !== "0.15s"
        || (run.retainsTopLayer ? !shades(run.closed) : close.display !== "none")) {
        failures.push(`${name}: scrim did not fade out over 150 ms`);
      }
      if (run.retainsTopLayer && run.cssInert) {
        const faceFades = run.closed.some(frame => frame.opacity > 0 && frame.opacity < 1);
        if (close.interactivity !== "inert" || !faceFades || closed.transform === close.transform) {
          failures.push(`${name}: closing face did not animate while inert`);
        }
      }
    }
    if (!close.focusReturned || !close.openerReachable || run.firstCloseEvents !== 1 || run.closes !== 2 || !run.reopened) {
      failures.push(`${name}: changed close lifecycle`);
    }
  }
  assert.deepEqual(failures, []);
});
