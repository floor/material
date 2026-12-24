// Compare document-level and shadow dial motion at fixed points in the transition.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import { renderElement } from "../src/ssr/index";
import { registerStyles } from "../src/elements/index";
import { baseStyles } from "../scripts/style-manifest";
import type createTimePicker from "../src/components/timepicker";
import { engines, test, type Page } from "./fixtures";

const ANGLE = "--mtrl-time-picker-angle";
const RADIUS = "--mtrl-time-picker-radius";
const FACE = ".mtrl-time-picker__dial-face";
const compile = (...entries: string[]) => sass.compileString(entries.map(name => `@use "${name}";`).join("\n"), {
  loadPaths: [resolve("src/styles")], style: "compressed", logger: sass.Logger.silent,
}).css;
let styles: Record<string, string>;

const entry = resolve("timepicker-motion-entry.ts");
let code: string;
let base: string;
let cspSite: ReturnType<typeof Bun.serve>;
type Surface = "factory" | "client" | "server";
const springDurations = { standard: 325, fast: 425, default: 450 } as const;
type Spring = keyof typeof springDurations;
type FixtureWindow = typeof globalThis & {
  createTimePicker: typeof createTimePicker;
  createButton: typeof import("../src/components/button").default;
  defineTimepicker: typeof import("../src/elements/timepicker").defineTimepicker;
  defineButton: typeof import("../src/elements/button").defineButton;
};

const frame = (page: Page) => page.evaluate(() => new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

async function setUp(page: Page, surface: Surface, spring: Spring, options: {
  inner?: boolean; csp?: boolean; factoryCss?: boolean; initialValue?: string;
} = {}) {
  const dialSpring = spring === "standard" ? undefined : `${spring}-spatial` as const;
  const settings = dialSpring ? { "dial-spring": dialSpring } : {};
  const value = options.initialValue ?? (options.inner ? "19:00" : "07:00");
  const format: "24h" | "12h" = options.inner ? "24h" : "12h";
  const attrs = { value, format, ...settings };
  const markup = surface === "server" ? renderElement("m-timepicker", attrs)
    : surface === "client" ? `<m-timepicker value="${value}" format="${format}" ${dialSpring ? `dial-spring="${dialSpring}"` : ""}></m-timepicker>` : "";
  if (options.csp) await page.goto(cspSite.url.href);
  else {
    await page.setContent(`<!doctype html><html data-theme="baseline"><body>${markup}</body></html>`);
    await page.addStyleTag({ content: surface === "factory" || options.factoryCss ? base + Object.values(styles).join("") : base });
  }
  assert.equal(await page.locator("m-timepicker").count(), surface === "factory" ? 0 : 1);
  if (surface !== "factory") {
    assert.equal(await page.locator("m-timepicker").evaluate(host => !!host.shadowRoot), surface === "server");
  }
  await page.addScriptTag({ content: code });
  await page.evaluate(({ surface, dialSpring, value, format }) => {
    const app = window as unknown as FixtureWindow;
    if (surface === "factory") {
      const picker = app.createTimePicker({ value, format, dialSpring });
      document.body.append(picker.element);
      picker.open();
    } else {
      app.defineTimepicker();
      (document.querySelector("m-timepicker") as HTMLElement & { show(): void }).show();
    }
  }, { surface, dialSpring, value, format });
  await frame(page);
  const actions = page.locator([
    ".mtrl-time-picker__toggle-type.mtrl-icon-button",
    ".mtrl-time-picker__cancel.mtrl-button--text",
    ".mtrl-time-picker__confirm.mtrl-button--text",
  ].join(","));
  assert.equal(await actions.count(), 3, `${surface}: Material action markup`);
  assert.equal(await actions.locator(".mtrl-ripple").count(), 3, `${surface}: action ripples`);
  assert.deepEqual(await actions.evaluateAll(buttons => buttons.map(button =>
    getComputedStyle(button, "::after").height)), ["48px", "48px", "48px"], `${surface}: action targets`);

}

interface DialReading {
  start: number;
  immediate: number;
  target: number;
  duration: number | null;
  times: number[];
  values: number[];
}

async function sample(page: Page, property = ANGLE, choiceName = "Hour 12 of 12", full = false) {
  const face = page.locator(FACE);
  const box = await page.getByRole("option", { name: choiceName, exact: true }).boundingBox();
  assert(box);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  const probe = await face.evaluateHandle((element, { property, full }) => {
    const reading: { sample?: DialReading; pending?: Promise<DialReading> } = {};
    const css = () => parseFloat(getComputedStyle(element).getPropertyValue(property));
    const start = css();

    // The dial has already installed its handler. The transition starts on the
    // next style recalc, which a loaded engine can run after this dispatch, so
    // poll for it (bounded) before pausing and sampling rather than sampling a
    // transition that has not started.
    element.addEventListener("pointerdown", () => {
      const immediate = css();
      let settle!: (value: DialReading) => void;
      reading.pending = new Promise<DialReading>(resolve => { settle = resolve; });
      const begin = performance.now();
      const take = () => {
        // The press must have taken effect: the dial sets the target in or
        // after this dispatch, and a loaded engine can delay it, so sample
        // only once the target has moved and its transition exists.
        const current = parseFloat((element as HTMLElement).style.getPropertyValue(property));
        const motion = element.getAnimations().find(animation =>
          animation instanceof CSSTransition && animation.transitionProperty === property);
        if ((current === start || !motion) && performance.now() - begin < 500) {
          requestAnimationFrame(take);
          return;
        }
        // The dial applies the new target in or after this dispatch, so read it
        // with the transition, not at the pointerdown.
        const target = current;
        const duration = motion?.effect?.getTiming().duration;
        motion?.pause();
        // Cover every knot of a 25-point linear() easing, including the peak.
        const times = full && typeof duration === "number"
          ? Array.from({ length: 97 }, (_, i) => i * duration / 96)
          : [0, 50, 100, 150, 200, 250, 300, 375];
        const values = times.map(time => {
          if (motion) motion.currentTime = time;
          return css();
        });
        reading.sample = { start, immediate, target, duration: typeof duration === "number" ? duration : null, times, values };
        settle(reading.sample);
      };
      take();
    }, { once: true });
    return reading;
  }, { property, full });
  try {
    await page.mouse.down();
    const result = await probe.evaluate(reading => reading.pending ?? reading.sample);
    assert(result, "Pointer did not reach the dial");
    return result;
  } finally {
    await page.mouse.up();
    await probe.dispose();
  }
}

function radiusInterpolates({ start, target, duration, values }: DialReading, expectedDuration: number) {
  const low = Math.min(start, target);
  const high = Math.max(start, target);
  return duration === expectedDuration && high - low >= 1 && values.some(value => value > low && value < high);
}

async function readDensity(page: Page, withBase: boolean) {
  await page.setContent('<!doctype html><html data-theme="baseline"><body><div id="density" style="--mtrl-density:-3"><m-button label="Element"></m-button></div></body></html>');
  if (withBase) await page.addStyleTag({ content: base });
  await page.addStyleTag({ content: styles.button });
  await page.addScriptTag({ content: code });
  return page.evaluate(() => {
    const app = window as unknown as FixtureWindow;
    const holder = document.getElementById("density")!;
    app.defineButton();
    const factory = app.createButton({ text: "Factory" });
    holder.append(factory.element);
    const read = (button: Element) => ({ height: button.getBoundingClientRect().height,
      density: getComputedStyle(button).getPropertyValue("--mtrl-density").trim() });
    const element = holder.querySelector("m-button")!.shadowRoot!.querySelector("button")!;
    const inherited = [read(factory.element), read(element)];
    holder.style.transition = "--mtrl-density 200ms linear";
    holder.style.setProperty("--mtrl-density", "0");
    read(element);
    const motion = holder.getAnimations().find(animation =>
      animation instanceof CSSTransition && animation.transitionProperty === "--mtrl-density");
    if (motion) {
      motion.pause();
      motion.currentTime = 100;
    }
    const midpoint = { active: !!motion, values: [read(factory.element), read(element)] };
    motion?.finish();
    holder.style.transition = "none";
    holder.style.setProperty("--mtrl-density", "invalid");
    return { inherited, midpoint, invalid: [read(factory.element), read(element)] };
  });
}

async function checkRegistrations(page: Page) {
  await page.setContent("<!doctype html>");
  await page.addScriptTag({ content: code });
  return page.evaluate(({ angle, radius, code }) => {
    const window = globalThis as unknown as FixtureWindow;
    const read = (doc: Document) => {
      const probe = doc.createElement("div");
      doc.body.append(probe);
      for (const name of [angle, radius]) probe.style.setProperty(name, "invalid");
      const style = doc.defaultView!.getComputedStyle(probe);
      return [style.getPropertyValue(angle).trim(), style.getPropertyValue(radius).trim()];
    };

    const app = window.CSS.registerProperty.bind(window.CSS);
    app({ name: angle, syntax: "<angle>", inherits: true, initialValue: "37deg" });
    const calls: PropertyDefinition[] = [];
    window.CSS.registerProperty = property => { calls.push(property); app(property); };
    window.defineTimepicker({ prefix: "probe" });
    const before = read(document);
    const host = document.createElement("probe-timepicker");
    document.body.append(host);
    document.body.append(document.createElement("probe-timepicker"));
    const local = read(document);
    const frame = document.createElement("iframe");
    document.body.append(frame);
    const foreign = frame.contentDocument!;
    const fresh = read(foreign);
    foreign.body.append(foreign.adoptNode(host));
    const adopted = read(foreign);
    const isolated = frame.contentWindow as unknown as FixtureWindow;
    isolated.eval(code);
    isolated.defineTimepicker({ prefix: "frame" });
    foreign.body.append(foreign.createElement("frame-timepicker"));
    return { before, local, fresh, adopted, builtInFrame: read(foreign), calls };
  }, { angle: ANGLE, radius: RADIUS, code });
}

// The script ran in all three engines.
engines("chromium", "firefox", "webkit");
test.use({ plainChromium: true });

test.beforeAll(async () => {
  styles = {
    ripple: compile("utilities/ripple"),
    progress: compile("components/progress"),
    button: compile("components/button"),
    "icon-button": compile("components/icon-button"),
    timepicker: compile("components/timepicker"),
  };
  registerStyles(styles);

  const browserCode = await Bun.build({
    entrypoints: [entry], target: "browser", format: "iife",
    plugins: [{ name: "timepicker-motion", setup(build) {
      build.onResolve({ filter: /timepicker-motion-entry\.ts$/ }, () => ({ path: entry }));
      build.onLoad({ filter: /timepicker-motion-entry\.ts$/ }, () => ({
        contents: `
        import createTimePicker from "./src/components/timepicker";
        import createButton from "./src/components/button";
        import { defineTimepicker, defineButton, registerStyles } from "./src/elements";
        registerStyles(${JSON.stringify(styles)});
        Object.assign(window, { createTimePicker, createButton, defineTimepicker, defineButton });
      `,
        loader: "ts",
      }));
    } }],
  });
  assert(browserCode.success, String(browserCode.logs));
  code = await browserCode.outputs[0]!.text();
  base = compile(...baseStyles);
  cspSite = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch(request) {
      if (new URL(request.url).pathname === "/base.css")
        return new Response(base, { headers: { "Content-Type": "text/css" } });
      return new Response(`<!doctype html><html data-theme="baseline">
        <link rel="stylesheet" href="/base.css"><body>
        ${renderElement("m-timepicker", { value: "07:00" })}
        </body></html>`, { headers: {
        "Content-Type": "text/html",
        "Content-Security-Policy": "style-src 'self'",
      } });
    },
  });
});

test.afterAll(() => {
  cspSite.stop(true);
});

test("timepicker element motion", async ({ launchBrowser, browserName: name }) => {
  const failures: string[] = [];
  const browser = await launchBrowser();
  try {
    for (const surface of ["factory", "client", "server"] as const) {
      for (const spring of ["standard", "fast", "default"] as const) {
        const page = await browser.newPage({ reducedMotion: "no-preference" });
        try {
          await setUp(page, surface, spring);
          const result = await sample(page);
          console.log(JSON.stringify({ name, surface, spring, ...result }));
          const expected = springDurations[spring];
          const peak = Math.max(...result.values);
          const hasExpectedPeak = spring === "fast" ? peak >= 10 : spring === "default" ? peak >= 1 && peak <= 4 : peak < 0.5;
          if (result.duration !== expected || Math.abs(result.values[0]! - result.start) > 2 || !hasExpectedPeak)
            failures.push(`${name} / ${surface} / ${spring}: dial does not follow the spring`);
        } finally {
          await page.close();
        }
      }
    }
    for (const surface of ["factory", "client"] as const) {
      for (const [unit, choice] of [["hour", "Hour 6 of 12"], ["minute", "Minute 30 of 60"]] as const) {
        const page = await browser.newPage({ reducedMotion: "no-preference" });
        try {
          await setUp(page, surface, "standard", { initialValue: "12:00" });
          if (unit === "minute") await page.locator('[data-type="minute"]').click();
          await page.locator(FACE).evaluate(face =>
            Promise.allSettled(face.getAnimations({ subtree: true }).map(animation => animation.finished)));
          const result = await sample(page, ANGLE, choice, true);
          const travel = result.target - result.start;
          const overshoot = Math.max(0, ...result.values.map(value => Math.sign(travel) * (value - result.target)));
          const label = `${name} / ${surface} / 180° ${unit}`;
          console.log(`${label}: ${overshoot.toFixed(3)}° overshoot (${result.duration} ms)`);
          if (result.duration !== springDurations.standard || Math.abs(Math.abs(travel) - 180) > 0.01 || overshoot >= 0.5)
            failures.push(`${label}: expected a half-turn with less than 0.5° overshoot`);
        } finally { await page.close(); }
      }
    }
    for (const surface of ["factory", "client", "server"] as const) {
      const page = await browser.newPage();
      try {
        await setUp(page, surface, "fast", { inner: true });
        const result = await sample(page, RADIUS, "Hour 0");
        console.log(JSON.stringify({ name, surface, radius: result }));
        if (!radiusInterpolates(result, springDurations.fast))
          failures.push(`${name} / ${surface}: dial radius does not interpolate`);
      } finally { await page.close(); }
    }

    const jump = await browser.newPage({ reducedMotion: "no-preference" });
    try {
      await setUp(jump, "factory", "fast", { inner: true });
      await jump.locator(FACE).evaluate((face: HTMLElement) => { face.style.transitionTimingFunction = "step-start"; });
      const result = await sample(jump, RADIUS, "Hour 0");
      const expected = springDurations.fast;
      console.log(JSON.stringify({ name, radiusJumpControl: result }));
      assert.equal(result.duration, expected);
      assert(result.start < result.target);
      assert(result.values.every(value => value === result.target));
      assert(!radiusInterpolates(result, expected), `${name}: a step jump must fail the interpolation check`);
    } finally { await jump.close(); }

    const csp = await browser.newPage();
    try {
      await setUp(csp, "server", "standard", { csp: true });
      const result = await sample(csp);
      console.log(JSON.stringify({ name, csp: result }));
      if (result.duration !== springDurations.standard)
        failures.push(`${name}: dial does not interpolate under strict style CSP`);
      assert.equal(await csp.locator("m-timepicker").evaluate(host => host.shadowRoot!.querySelectorAll("style").length), 0);
    } finally { await csp.close(); }

    const coexist = await browser.newPage();
    try {
      await setUp(coexist, "client", "fast", { factoryCss: true });
      const result = await sample(coexist);
      if (result.duration !== springDurations.fast || Math.abs(result.values[0]! - result.start) > 2)
        failures.push(`${name}: factory and element registrations disagree`);
    } finally { await coexist.close(); }

    const reduced = await browser.newPage({ reducedMotion: "reduce" });
    try {
      await setUp(reduced, "client", "fast");
      const result = await sample(reduced);
      if (result.duration !== null || result.immediate !== result.target)
        failures.push(`${name}: reduced motion still animates`);
    } finally { await reduced.close(); }

    const realm = await browser.newPage();
    try {
      const result = await checkRegistrations(realm);
      console.log(JSON.stringify({ name, registered: result }));
      assert.deepEqual(result.before, ["37deg", "invalid"]);
      assert.deepEqual(result.local, ["37deg", "101px"]);
      assert.deepEqual(result.fresh, ["invalid", "invalid"]);
      // A same-task adoption preserves the component and skips its setup.
      assert.deepEqual(result.adopted, ["invalid", "invalid"]);
      assert.deepEqual(result.builtInFrame, ["0deg", "101px"]);
      assert.deepEqual(result.calls.map(({ name }) => name), [ANGLE, RADIUS]);
    } catch (error) {
      failures.push(`${name} / registration: ${String(error)}`);
    } finally { await realm.close(); }

    for (const withBase of [false, true]) {
      const page = await browser.newPage();
      try { console.log(JSON.stringify({ name, withBase, density: await readDensity(page, withBase) })); }
      finally { await page.close(); }
    }
  } finally {
    await browser.close();
  }
  assert.deepEqual(failures, []);
  console.log("Time picker dial motion checks passed.");
});
