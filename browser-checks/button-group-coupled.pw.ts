import assert from "node:assert/strict";
import { resolve } from "node:path";
// Converted from scripts/check-button-group-coupled.ts: its loop over the three
// engines is the project; it opened extra pages with options in Chromium, so it
// takes launchBrowser (the script called engine.launch() for every engine).
import { engines, test, type Page } from "./fixtures";

const dist = resolve(process.env.BUTTON_GROUP_TEST_DIST ?? "dist");
// Synthetic font with wide glyphs for the fixture labels. No network font is needed.
const wideFont = "d09GMgABAAAAAAFgAAoAAAAAAtgAAAEZAAEAAAAAAAAAAAAAAAAAAAAAAAAAAAAABmAAgQYKHDcBNgIkAwgLBgAEIAVvBysbOAIgngPuzgZDhKKAPJZhav35/uYW8Xz8vXnuzNuW1nE9VrU0jHg04GGPcBf8I3O7eElff4jPVu9NxEtRPLIOlREj65Dpf4BfsgnOiaOT41bigWIetbaA7KQtoMADSW+4c8+KiEt5HDbqTrOZGagB3Y7Gg67pf/Qa+BQAWINC40gLjgzvACf2tLkHIpXNF8uUGt0kJXalOHdvD/dMN+dMq7kA2AmMuIFQYCAYmAMGIEPfR/dcUnqVAACC8Pbx09xlf0TDH/F/gbCh+lUGQCsQphLGl4VpgAQAUPmiERBlCCgAAAw3AmILAWVhS8sggThzmHrZcX7Uqlw8dX3j/6L6A6CLeXy0F7FJp9fwSXyhXsbWgFgqUsjSAA==";
const fixture = `<!doctype html><html lang="en" data-theme="baseline">
<link rel="stylesheet" href="/dist/styles.css"><main></main>
<style>
  main { box-sizing: content-box; width: 850px; padding-inline: 22px }
  main > .mtrl-button-group--equal-width { width: 100% }
  main > .mtrl-button-group--equal-width[data-half] { width: 50%; min-width: 0 }
  main > m-button-group[equal-width] { display: block !important; box-sizing: content-box; padding-inline: 24px }
  main.delayed-font .mtrl-button__text { font-family: var(--fixture-font), sans-serif }
</style>
<script type="module">
import { createButtonGroup } from "/dist/components/button-group/index.js";
import "/dist/elements/css/button-group.js";
import "/dist/elements/css/icon-button.js";
import { defineButtonGroup } from "/dist/elements/button-group.js";
const labels = ["Bold", "Italic", "Underline"];
const main = document.querySelector("main");
let root, buttons, control, component, reference, appAnimation, trace = [], tick, fontIndex = 0;
const icon = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>';
const read = () => ({ width: root.getBoundingClientRect().width,
  buttons: buttons.map(button => {
    const rect = button.getBoundingClientRect();
    const label = button.querySelector(".mtrl-button__text");
    const glyph = button.querySelector("svg");
    // scrollWidth minus clientWidth reports whole pixels: at a fractional zoom
    // a label whose text is 0.02 px wider than its box reads as a whole 1 px.
    // The laid-out text and the label's own box are compared in their units.
    let overflow = 0;
    if (label) {
      const range = document.createRange();
      range.selectNodeContents(label);
      overflow = Math.max(0, range.getBoundingClientRect().width - label.getBoundingClientRect().width);
    }
    return { left: rect.left, width: rect.width,
      clip: overflow,
      iconRoom: glyph ? rect.width - glyph.getBoundingClientRect().width : null };
  })
});
const record = (phase, event, frameTime) => {
  const queried = [...root.getRootNode().querySelectorAll("button")];
  trace.push({ phase, time: performance.now(),
    index: event ? buttons.indexOf(event.composedPath().find(node => buttons.includes(node))) : -1,
    ...read(), frameTime,
    animationTimes: buttons.map(button => pressAnimation(button)?.currentTime ?? null),
    originalButtons: queried.length === buttons.length && queried.every((button, index) => button === buttons[index])
  });
};
const isTransfer = animation => animation.effect?.getKeyframes().some(keyframe => keyframe.minWidth !== undefined);
const pressAnimation = button => {
  const animations = button.getAnimations();
  return animations.find(isTransfer) ?? animations.find(animation => animation.transitionProperty === "width");
};
const capture = event => { if (buttons?.some(button => event.composedPath().includes(button))) record(event.type, event); };
for (const key of ["pointerdown", "pointerup"]) document.addEventListener(key, capture, true);
window.groupFixture = {
  mount(mode, options) {
    cancelAnimationFrame(tick);
    trace = [];
    main.replaceChildren();
    main.style.width = "850px";
    main.classList.toggle("delayed-font", !!options.font);
    if (options.font) main.style.setProperty("--fixture-font", '"Wide Fixture ' + (++fontIndex) + '"');
    main.dir = options.dir || "ltr";
    main.style.zoom = options.zoom || "1";
    const items = labels.map((text, index) => options.icon && index === 1
      ? { icon, ariaLabel: text }
      : { text, disabled: options.disabled && index === 0 });
    if (mode === "factory") {
      const config = { kind: "standard", size: options.size || "l", equalWidth: !!options.equal, buttons: items };
      component = createButtonGroup(config);
      root = component.element;
      if (options.control) reference = createButtonGroup(config);
      main.append(root);
    } else {
      defineButtonGroup();
      const makeGroup = () => {
        const host = document.createElement("m-button-group");
        host.setAttribute("size", options.size || "l");
        host.toggleAttribute("equal-width", !!options.equal);
        host.innerHTML = labels.map(label => '<m-button-group-item>' + label + '</m-button-group-item>').join("");
        main.append(host);
        if (options.equal) {
          const style = document.createElement("style");
          style.textContent = ".mtrl-button-group--equal-width { width: 100% }";
          host.shadowRoot.append(style);
        }
        return host.shadowRoot.querySelector(".mtrl-button-group");
      };
      root = makeGroup();
      if (options.control) control = makeGroup();
    }
    root.toggleAttribute("data-half", !!options.half);
    buttons = [...root.querySelectorAll("button")];
    if (options.control) {
      if (mode === "factory") control = reference.element;
      control.toggleAttribute("data-half", !!options.half);
      control.style.visibility = "hidden";
      if (mode === "factory") main.append(control);
    }
    return read();
  },
  point(index) {
    const { x, y, width, height } = buttons[index].getBoundingClientRect();
    return { x: x + width / 2, y: y + height / 2 };
  },
  width(index) { return buttons[index].getBoundingClientRect().width; },
  pressTiming(index) {
    const animation = pressAnimation(buttons[index]);
    return { time: animation?.currentTime ?? null, finished: animation?.playState === "finished" };
  },
  pressDuration(index) {
    const animation = pressAnimation(buttons[index]);
    const duration = animation?.effect?.getTiming().duration;
    return typeof duration === "number" ? duration : null;
  },
  pressAt(time) {
    const animations = buttons.map(pressAnimation);
    if (animations.some(animation => !animation)) throw new Error("Missing press animation");
    const times = animations.map(animation => animation.currentTime);
    try {
      for (const animation of animations) {
        animation.pause();
        animation.currentTime = time;
      }
      return read();
    } finally {
      animations.forEach((animation, index) => { animation.currentTime = times[index]; });
    }
  },
  start() {
    const sample = frameTime => { record("frame", undefined, frameTime); tick = requestAnimationFrame(sample); };
    tick = requestAnimationFrame(sample);
  },
  stop() { cancelAnimationFrame(tick); return trace; },
  async update(kind) {
    if (kind === "label") {
      for (const group of [root, control]) {
        group.querySelectorAll(".mtrl-button__text")[1].textContent = "A much longer button label during release";
      }
    } else if (kind === "font") {
      const family = '"Wide Fixture ' + fontIndex + '"';
      const sheet = document.createElement("style");
      sheet.textContent = '@font-face { font-family: ' + family + '; src: url(/wide.woff2?' + fontIndex + ') }';
      document.head.append(sheet);
      await document.fonts.load("20px " + family, labels.join(""));
      await document.fonts.ready;
    } else if (kind === "font-family") {
      for (const group of [root, control]) {
        group.querySelector(".mtrl-button__text").style.fontFamily = '"Wide Fixture 1", sans-serif';
      }
    } else if (kind === "density") {
      component.setDensity("compact");
      reference.setDensity("compact");
    } else main.style.width = "700px";
  },
  layout() { return { active: read(), neutral: control.getBoundingClientRect().width,
    neutralButtons: [...control.querySelectorAll("button")].map(button => button.getBoundingClientRect().width) }; },
  caller() {
    const style = buttons[0].style;
    style.transition = "opacity 2s linear";
    void buttons[0].offsetWidth;
    style.opacity = "0.3";
  },
  callerWidth() {
    const button = buttons[0];
    button.style.transition = "width 2s linear";
    button.style.width = button.getBoundingClientRect().width + "px";
    void button.offsetWidth;
    button.style.width = "190px";
  },
  startAppAnimation() {
    const button = buttons[0];
    const from = button.getBoundingClientRect().width;
    appAnimation = button.animate([{ width: from + "px" }, { width: "250px" }], { duration: 600, fill: "both" });
  },
  appAnimationTime() { return Number(appAnimation.currentTime ?? 0); },
  appAnimationWidth() {
    const timing = appAnimation.effect.getComputedTiming();
    const [from, to] = appAnimation.effect.getKeyframes().map(keyframe => parseFloat(keyframe.width));
    return { expected: from + (to - from) * timing.progress, actual: buttons[0].getBoundingClientRect().width };
  },
  callerWidthState() {
    return { style: buttons[0].style.transition, width: buttons[0].style.width,
      running: buttons[0].getAnimations().some(animation => animation.transitionProperty === "width" && animation.playState === "running") };
  },
  pointer(type, id, index) {
    const destination = type === "pointerdown" ? buttons[index] : document;
    destination.dispatchEvent(new PointerEvent(type, { button: 0, pointerId: id, pointerType: "touch", bubbles: true, composed: true }));
    return read();
  },
  resting() {
    return { box: read(), moving: buttons.some(button => button.getAnimations().some(isTransfer)) };
  },
  destroy() {
    const cues = buttons.flatMap(button => button.getAnimations().filter(isTransfer));
    component.destroy();
    return {
      listed: buttons.some(button => button.getAnimations().some(isTransfer)),
      states: cues.map(cue => cue.playState),
    };
  },
  disableButton(index) { component.disableButton(index); },
  roundingBox() {
    this.mount("factory", { zoom: 0.84109 });
    const button = buttons[0];
    const label = button.querySelector(".mtrl-button__text");
    const zoom = parseFloat(getComputedStyle(main).zoom) || 1;
    const range = document.createRange();
    range.selectNodeContents(label);
    const text = range.getBoundingClientRect().width / zoom;
    for (const delta of [0.02, 0.04, 0.08, 0.16, 0.3]) {
      label.style.width = (text - delta) + "px";
      const integerClip = label.scrollWidth - label.clientWidth;
      const overflow = (() => {
        range.selectNodeContents(label);
        return range.getBoundingClientRect().width - label.getBoundingClientRect().width;
      })() / zoom;
      if (integerClip === 1 && overflow <= 0.5) {
        const clip = read().buttons[0].clip;
        label.style.width = "";
        return { delta, integerClip, overflow, clip };
      }
    }
    label.style.width = "";
    return { delta: null, integerClip: 0, overflow: 0, clip: 0 };
  },
  forceClip() {
    this.mount("factory", { zoom: 0.84109 });
    const button = buttons[0];
    const label = button.querySelector(".mtrl-button__text");
    const range = document.createRange();
    range.selectNodeContents(label);
    const text = range.getBoundingClientRect().width;
    button.style.width = (text - 5) + "px";
    return read().buttons[0].clip;
  },
  callerState() {
    return { style: buttons[0].style.transition,
      running: buttons[0].getAnimations().some(animation => animation.transitionProperty === "opacity" && animation.playState === "running") };
  },
};
</script>`;

type Box = { left: number; width: number; clip: number; iconRoom: number | null };
type Reading = { width: number; buttons: Box[] };
type Frame = Reading & {
  phase: string; time: number; frameTime?: number; index: number; originalButtons: boolean;
  animationTimes: (number | null)[];
};
type Setup = { size?: string; dir?: string; equal?: boolean; control?: boolean; half?: boolean; font?: boolean; icon?: boolean; zoom?: number; disabled?: boolean };
declare global {
  interface Window { groupFixture: {
    mount(mode: string, options: Setup): Reading;
    point(index: number): {x: number; y: number};
    width(index: number): number;
    pressTiming(index: number): { time: number | null; finished: boolean };
    pressDuration(index: number): number | null;
    pressAt(time: number): Reading;
    start(): void;
    stop(): Frame[];
    update(kind: "label" | "font" | "font-family" | "resize" | "density"): Promise<void>;
    layout(): { active: Reading; neutral: number; neutralButtons: number[] };
    caller(): void;
    callerState(): { style: string; running: boolean };
    callerWidth(): void;
    startAppAnimation(): void;
    appAnimationTime(): number;
    appAnimationWidth(): { expected: number; actual: number };
    callerWidthState(): { style: string; running: boolean; width: string };
    pointer(type: string, id: number, index?: number): Reading;
    resting(): { box: Reading; moving: boolean };
    destroy(): { listed: boolean; states: string[] };
    disableButton(index: number): void;
    roundingBox(): { delta: number | null; integerClip: number; overflow: number; clip: number };
    forceClip(): number;
  } }
}

let server: ReturnType<typeof Bun.serve>;

test.beforeAll(() => {
  server = Bun.serve({ hostname: "127.0.0.1", port: 0, async fetch(request) {
    const name = new URL(request.url).pathname;
    if (name === "/") return new Response(fixture, { headers: { "Content-Type": "text/html" } });
    if (name === "/wide.woff2") {
      await Bun.sleep(30);
      return new Response(Uint8Array.fromBase64(wideFont), { headers: { "Content-Type": "font/woff2" } });
    }
    if (!name.startsWith("/dist/")) return new Response(null, { status: 404 });
    const file = resolve(dist, name.slice(6));
    return file.startsWith(dist + "/") ? new Response(Bun.file(file)) : new Response(null, { status: 404 });
  } });
});

test.afterAll(() => {
  server.stop(true);
});

async function press(page: Page, index: number): Promise<void> {
  const point = await page.evaluate(index => window.groupFixture.point(index), index);
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
}

const motionTimeout = { timeout: 2000 };
const describeFrames = (frames: Frame[]) => JSON.stringify(frames.map(({ phase, time, frameTime, buttons, animationTimes }) => ({
  phase, time, frameTime, widths: buttons.map(button => button.width), animationTimes,
})));

async function waitForWidth(page: Page, index: number, rest: Reading, minimumTime?: number): Promise<void> {
  const width = rest.buttons[index].width;
  try {
    await page.waitForFunction(({ index, width, minimumTime }) => {
      const fixture = window.groupFixture;
      if (fixture.width(index) <= width + 1) return false;
      if (minimumTime === undefined) return true;
      const { time, finished } = fixture.pressTiming(index);
      return finished || (time !== null && time >= minimumTime);
    }, { index, width, minimumTime }, motionTimeout);
  } catch (cause) {
    const timing = minimumTime === undefined ? "" : ` and reach ${minimumTime} ms of press motion`;
    throw new Error(`button ${index + 1} did not grow beyond ${width + 1} px${timing} within ${motionTimeout.timeout} ms`, { cause });
  }
}

function observePress(frames: Frame[], down: Frame | undefined, release: Frame | undefined) {
  if (!down) return { firstFrame: undefined, growthFrame: null };
  const during = frames.slice(frames.indexOf(down) + 1, release && frames.indexOf(release))
    .filter(frame => frame.phase === "frame");
  // The second button may be compressed when its press starts.
  const start = down.buttons[down.index].width;
  // Measure onset with a subpixel tolerance. The held check still requires a full pixel of growth.
  const firstGrowing = during.findIndex(frame => frame.buttons[down.index].width > start + 0.05);
  return { firstFrame: during[0], growthFrame: firstGrowing < 0 ? null : firstGrowing + 1 };
}

async function rapid(page: Page, mode: string, setup: Setup, gap: number, logCold = false): Promise<void> {
  const rest = await page.evaluate(({ mode, setup }) => window.groupFixture.mount(mode, setup), { mode, setup });
  await page.evaluate(() => window.groupFixture.start());
  let failure: unknown;
  try {
    await press(page, 0);
    await waitForWidth(page, 0, rest, 150);
    const second = await page.evaluate(() => window.groupFixture.point(1));
    await page.mouse.up();
    // The gap is stimulus between gestures, independent of rendering progress.
    if (gap) await Bun.sleep(gap);
    await page.mouse.move(second.x, second.y);
    await page.mouse.down();
    await waitForWidth(page, 1, rest, 130);
    await page.mouse.up();
    await page.waitForFunction(() => !window.groupFixture.resting().moving, undefined, motionTimeout);
  } catch (error) {
    failure = error;
  }
  const frames = await page.evaluate(() => window.groupFixture.stop());
  const downs = frames.filter(frame => frame.phase === "pointerdown");
  const releases = frames.filter(frame => frame.phase === "pointerup");
  const presses = [0, 1].map(index => observePress(frames, downs[index], releases[index]));
  if (logCold) {
    const currentTimeMs = presses.map((_, index) => releases[index]?.animationTimes[index] ?? null);
    const firstFrameTimesMs = presses.map(({ firstFrame }, index) => firstFrame?.animationTimes[index] ?? null);
    const growthFrames = presses.map(({ growthFrame }) => growthFrame);
    console.log(`webkit cold ${mode}, gap ${gap} ms: ${JSON.stringify({ currentTimeMs, firstFrameTimesMs, growthFrames })}`);
  }
  if (failure) {
    throw new Error(`${String(failure)}; rest ${JSON.stringify(rest.buttons.map(button => button.width))}; frames ${describeFrames(frames)}`);
  }
  assert.deepEqual(downs.map(frame => frame.index), [0, 1], "the presses reached both buttons");
  assert.equal(releases.length, 2);
  assert.ok(frames.every(frame => frame.originalButtons), "queries keep the original buttons in their original order");
  assert.ok(releases[0].buttons[0].width > rest.buttons[0].width + 1,
    `the first press visibly transfers width; frames ${describeFrames(frames)}`);
  assert.ok(releases[1].buttons[1].width > rest.buttons[1].width + 1,
    `the second press visibly transfers width; frames ${describeFrames(frames)}`);
  for (const [index, { firstFrame, growthFrame }] of presses.entries()) {
    assert.ok(typeof firstFrame?.animationTimes[index] === "number",
      `press ${index + 1} must have an animation on the first recorded frame; frames ${describeFrames(frames)}`);
    assert.ok(growthFrame !== null && growthFrame <= 4,
      `press ${index + 1} must grow within four recorded frames (observed ${growthFrame ?? "no growth"}); frames ${describeFrames(frames)}`);
  }
  const secondDown = downs[1];
  const firstPaint = frames.slice(frames.indexOf(secondDown) + 1).find(frame => frame.phase === "frame");
  assert.ok(firstPaint);
  const drift = Math.max(...frames.map(frame => Math.abs(frame.width - rest.width)));
  const clip = Math.max(...frames.flatMap(frame => frame.buttons.map(button => button.clip)));
  const jump = Math.abs(firstPaint.buttons[2].left - secondDown.buttons[2].left);
  const iconRoom = Math.min(...frames.flatMap(frame => frame.buttons.flatMap(button => button.iconRoom ?? [])));
  assert.ok(iconRoom >= -0.5, `the icon has ${iconRoom.toFixed(2)} px of room`);
  const interval = secondDown.time - releases[0].time;
  assert.ok(drift <= 0.5 && clip <= 0.5 && jump <= 1,
    `gap ${interval.toFixed(1)} ms, drift ${drift.toFixed(2)} px, clip ${clip} px, boundary jump ${jump.toFixed(2)} px`);
}

async function expressivePressSpring(page: Page, engineName: string, mode: string): Promise<void> {
  const limit = 145;
  const rest = await page.evaluate(mode => window.groupFixture.mount(mode, {}), mode);
  await page.evaluate(() => window.groupFixture.start());
  let durations: (number | null)[] = [];
  let settled: Reading | undefined;
  let atZero: Reading | undefined;
  let atLimit: Reading | undefined;
  let failure: unknown;
  try {
    await press(page, 1);
    await waitForWidth(page, 1, rest, 40);
    durations = await page.evaluate(() => [0, 1, 2].map(index => window.groupFixture.pressDuration(index)));
    const targetDuration = durations[1] ?? 425;
    await page.waitForFunction((targetDuration) => {
      const timing = window.groupFixture.pressTiming(1);
      return timing.finished || (timing.time !== null && timing.time >= targetDuration) || !window.groupFixture.resting().moving;
    }, targetDuration, motionTimeout);
    // The start reading verifies that seeking actually moves the settled animation.
    ({ settled, atZero, atLimit } = await page.evaluate(time => ({
      settled: window.groupFixture.resting().box,
      atZero: window.groupFixture.pressAt(0),
      atLimit: window.groupFixture.pressAt(time),
    }), limit));
  } catch (error) {
    failure = error;
  }
  const frames = await page.evaluate(() => window.groupFixture.stop());
  await page.mouse.up();
  if (failure || !settled || !atZero || !atLimit) {
    throw new Error(`${String(failure ?? "missing settled reading")}; durations ${JSON.stringify(durations)}; frames ${describeFrames(frames)}`);
  }
  const downIndex = frames.findIndex(frame => frame.phase === "pointerdown");
  assert.ok(downIndex >= 0, "the press was recorded");
  const during = frames.slice(downIndex + 1).filter(frame => frame.phase === "frame");
  assert.ok(during.length >= 4, `expected sampled press frames, got ${during.length}`);
  const drift = Math.max(...during.map(frame => Math.abs(frame.width - rest.width)));
  const neighbours = [0, 2].map(index => {
    const w0 = rest.buttons[index].width;
    const wSettled = settled!.buttons[index].width;
    const narrowing = w0 - wSettled;
    const initial = (w0 - atZero!.buttons[index].width) / narrowing;
    const fraction = (w0 - atLimit!.buttons[index].width) / narrowing;
    return { index, w0, wSettled, narrowing, initial, fraction };
  });
  console.log(
    `  expressive press spring (${engineName} ${mode}): durations=${JSON.stringify(durations)} ms, ` +
    neighbours.map(n => `b${n.index} ${n.w0.toFixed(1)}->${n.wSettled.toFixed(1)} px (${(100 * n.initial).toFixed(2)}% at 0 ms, ${(100 * n.fraction).toFixed(2)}% at ${limit} ms)`).join(", ") +
    `, drift=${drift.toFixed(2)} px, frames=${during.length}`,
  );
  assert.deepEqual(durations, [425, 425, 425], `standard press width must run on the 425 ms fast spatial spring (got ${JSON.stringify(durations)} ms)`);
  for (const n of neighbours) {
    assert.ok(n.narrowing > 1, `neighbour ${n.index} must narrow while button 1 is pressed (narrowing ${n.narrowing.toFixed(2)} px)`);
    assert.ok(n.initial < 0.05, `neighbour ${n.index} must be below 5% narrowing at 0 ms (got ${(100 * n.initial).toFixed(2)}%)`);
    assert.ok(n.fraction >= 0.95, `neighbour ${n.index} must reach 95% narrowing within ${limit} ms on the fast spatial spring (got ${(100 * n.fraction).toFixed(2)}%)`);
  }
  assert.ok(drift <= 0.5, `group width drifted by ${drift.toFixed(2)} px during expressive press`);
}

async function callerMotion(page: Page): Promise<void> {
  const rest = await page.evaluate(() => window.groupFixture.mount("factory", {}));
  await press(page, 0);
  await waitForWidth(page, 0, rest);
  await page.mouse.up();
  await page.evaluate(() => window.groupFixture.caller());
  await page.waitForFunction(() => window.groupFixture.callerState().running, undefined, motionTimeout);
  const before = await page.evaluate(() => window.groupFixture.callerState());
  await press(page, 1);
  const after = await page.evaluate(() => window.groupFixture.callerState());
  await page.mouse.up();
  assert.deepEqual(before, { style: "opacity 2s linear", running: true });
  assert.deepEqual(after, before, "an unrelated caller transition keeps its declaration and playback");
}

async function callerWidth(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.groupFixture.mount("factory", {});
    window.groupFixture.callerWidth();
  });
  await page.waitForFunction(() => window.groupFixture.callerWidthState().running, undefined, motionTimeout);
  const before = await page.evaluate(() => window.groupFixture.callerWidthState());
  await press(page, 1);
  await page.mouse.up();
  const after = await page.evaluate(() => window.groupFixture.callerWidthState());
  assert.deepEqual(before, { style: "width 2s linear", running: true, width: "190px" });
  assert.deepEqual(after, before, "an app's width transition owns its dimensions for this press");
}

async function appAnimationDuringRelease(page: Page, mode: string): Promise<void> {
  const rest = await page.evaluate(mode => window.groupFixture.mount(mode, {}), mode);
  await press(page, 0);
  await waitForWidth(page, 0, rest);
  await page.mouse.up();
  await page.evaluate(() => window.groupFixture.startAppAnimation());
  await page.waitForFunction(() => window.groupFixture.appAnimationTime() >= 100, undefined, motionTimeout);
  const { expected, actual } = await page.evaluate(() => window.groupFixture.appAnimationWidth());
  assert.ok(Math.abs(expected - actual) <= 0.5, `the app's animation paints at ${actual}px, expected ${expected}px`);
}

async function overlappingPointers(page: Page): Promise<void> {
  await page.emulateMedia({ reducedMotion: "reduce" });
  try {
    const values = await page.evaluate(() => {
      const fixture = window.groupFixture;
      const rest = fixture.mount("factory", {});
      const first = fixture.pointer("pointerdown", 4, 0);
      const second = fixture.pointer("pointerdown", 7, 1);
      const earlierLift = fixture.pointer("pointerup", 4);
      const afterCancel = fixture.pointer("pointercancel", 7);
      return { rest, first, second, earlierLift, afterCancel, moving: fixture.resting().moving };
    });
    assert.ok(values.first.buttons[0].width > values.rest.buttons[0].width + 1);
    assert.ok(values.second.buttons[1].width > values.rest.buttons[1].width + 1);
    assert.deepEqual(values.earlierLift, values.second, "releasing the earlier pointer leaves the latest press in charge");
    assert.deepEqual(values.afterCancel, values.rest);
    assert.equal(values.moving, false, "the temporary geometry ends with the gesture");
  } finally { await page.emulateMedia({ reducedMotion: "no-preference" }); }
}

async function measureChangedLayout(page: Page, kind: "label" | "font" | "font-family" | "resize" | "density", half = false, mode = "factory", whileHeld = false): Promise<void> {
  const before = await page.evaluate(({ kind, half, mode }) =>
    window.groupFixture.mount(mode, { half, equal: kind === "resize", control: true, font: kind === "font",
      icon: kind === "density", size: kind === "density" ? "s" : half ? "s" : "l" }), { kind, half, mode });
  await press(page, 0);
  await waitForWidth(page, 0, before);
  if (!whileHeld) await page.mouse.up();
  assert.ok(await page.evaluate(() => window.groupFixture.resting().moving), "there is a transfer to invalidate");
  await page.evaluate(async kind => {
    await window.groupFixture.update(kind);
    await new Promise<void>(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  }, kind);
  const moving = await page.evaluate(() => window.groupFixture.resting().moving);
  if (whileHeld) await page.mouse.up();
  assert.equal(moving, false, "an invalidated transfer leaves neutral layout in control");
  if (kind === "density") await page.evaluate(async () => {
    await Promise.allSettled(document.getAnimations().map(animation => animation.finished));
  });
  const { active, neutral, neutralButtons } = await page.evaluate(() => window.groupFixture.layout());
  assert.ok(Math.abs(before.width - neutral) > 1, "the unpressed reference changed size");
  assert.ok(Math.abs(active.width - neutral) <= 0.5, `painted width ${active.width}, neutral width ${neutral}`);
  const transfer = active.buttons.reduce((total, button, index) => total + button.width - neutralButtons[index], 0);
  assert.ok(Math.abs(transfer) <= 0.5, `the buttons' total width moved by ${transfer} px`);
  assert.ok(active.buttons.every(button => button.clip <= 0.5), "the changed labels have their neutral width");
}

engines("chromium", "firefox", "webkit");

test("button group coupled release", async ({ launchBrowser, browserName }) => {
  const failures: string[] = [];
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage({ viewport: { width: 1200, height: 600 } });
    await page.goto(server.url.href);
    await page.waitForFunction(() => window.groupFixture);
    let passed = 0;
    const check = async (name: string, run: () => Promise<void>) => {
      try { await run(); passed += 1; } catch (error) {
        failures.push(`${browserName} ${name}: ${String(error)}`);
        await page.mouse.up();
      }
    };
    for (const mode of ["factory", "element"]) {
      await check(`${mode} expressive press spring`, () => expressivePressSpring(page, browserName, mode));
    }
    for (const mode of ["factory", "element"]) {
      for (const gap of [0, 16, 50, 150, 200, 300]) {
        const logCold = browserName === "webkit" && mode === "factory" && gap === 0;
        await check(`${mode}, ${gap} ms`, () => rapid(page, mode, {}, gap, logCold));
      }
    }
    await check("RTL", () => rapid(page, "factory", { dir: "rtl" }, 16));
    await check("equal width", () => rapid(page, "factory", { equal: true }, 16));
    await check("icon room", () => rapid(page, "factory", { size: "xs", icon: true }, 16));
    await check("zoom", () => rapid(page, "factory", { zoom: 0.84109 }, 16));
    await check("zoom rounding is not a clip", async () => {
      const state = await page.evaluate(() => window.groupFixture.roundingBox());
      // Chromium rounds the pair alike and never reads the state; where it is
      // reached the clip must keep the real subpixel size, not a whole pixel.
      if (state.delta !== null) {
        assert.equal(state.integerClip, 1, `a subpixel overflow reads as one whole pixel (${state.integerClip} px)`);
        assert.ok(state.clip <= 0.5,
          `the same overflow keeps its real size (${state.overflow.toFixed(3)} px of text, read as ${state.clip})`);
      }
      const forced = await page.evaluate(() => window.groupFixture.forceClip());
      assert.ok(forced > 0.5, `a label 5 px narrower than its text reports the truncation (${forced} px)`);
    });
    await check("caller opacity", () => callerMotion(page));
    await check("caller width", () => callerWidth(page));
    for (const mode of ["factory", "element"]) {
      await check(mode + " app width animation started during release", () => appAnimationDuringRelease(page, mode));
    }
    await check("multiple pointers, reduced motion", () => overlappingPointers(page));
    for (const size of ["xs", "s", "m", "xl"]) {
      await check(size + " motion", () => rapid(page, "factory", { size }, 16));
    }
    await check("disabled", async () => {
      const rest = await page.evaluate(() => window.groupFixture.mount("factory", { disabled: true }));
      await press(page, 0);
      await page.mouse.up();
      const actual = await page.evaluate(() => window.groupFixture.resting());
      assert.deepEqual(actual, { box: rest, moving: false }, "a disabled button starts no sizing session");
    });
    for (const kind of ["label", "font", "font-family", "resize", "density"] as const) {
      await check(kind + " during release", () => measureChangedLayout(page, kind));
    }
    for (const kind of ["label", "font", "resize"] as const) {
      await check(kind + " while down", () => measureChangedLayout(page, kind, false, "factory", true));
    }
    await check("percentage width during release", () => measureChangedLayout(page, "resize", true));
    await check("padded host during release", () => measureChangedLayout(page, "resize", false, "element"));
    for (const end of ["pointerup", "pointercancel", "two pointers", "destroy"]) {
      await check("failed motion import: " + end, async () => {
        const failed = await browser.newPage({ viewport: { width: 1200, height: 600 }, reducedMotion: "no-preference" });
        try {
          await failed.route(/press-motion/, route => route.abort());
          await failed.goto(server.url.href);
          await failed.waitForFunction(() => window.groupFixture);
          const refused = failed.waitForEvent("requestfailed", request => request.url().includes("press-motion"));
          const rest = await failed.evaluate(two => {
            const fixture = window.groupFixture;
            const rest = fixture.mount("factory", {});
            if (two) fixture.pointer("pointerdown", 4, 0);
            fixture.pointer("pointerdown", 7, 1);
            return rest;
          }, end === "two pointers");
          await refused;
          await failed.waitForFunction(() => window.groupFixture.pressTiming(1).finished, undefined, motionTimeout);
          const held = await failed.evaluate(() => window.groupFixture.resting());
          assert.ok(held.box.buttons[1].width > rest.buttons[1].width + 1, "the failed import leaves a visible cue while held");
          if (end === "destroy") {
            const destroyed = await failed.evaluate(() => window.groupFixture.destroy());
            assert.deepEqual(destroyed, { listed: false, states: ["idle", "idle", "idle"] });
          } else {
            const released = await failed.evaluate(type => {
              const fixture = window.groupFixture;
              if (type === "two pointers") {
                fixture.pointer("pointerup", 4);
                const first = fixture.resting();
                fixture.pointer("pointerup", 7);
                return [first, fixture.resting()];
              }
              fixture.pointer(type, 7);
              return [fixture.resting()];
            }, end);
            const detail = JSON.stringify({ browserName, end, rest, held, released });
            for (const state of released) {
              assert.equal(state.moving, false, "the cue must be cancelled: " + detail);
              for (const [index, button] of state.box.buttons.entries()) {
                assert.ok(Math.abs(button.width - rest.buttons[index].width) <= 0.5, "button " + index + " returns to rest: " + detail);
              }
            }
          }
        } finally {
          await failed.close();
        }
      });
    }
    await check("motion import: disabled before handover", async () => {
      const delayed = await browser.newPage({ viewport: { width: 1200, height: 600 }, reducedMotion: "no-preference" });
      const gate = Promise.withResolvers<void>();
      try {
        await delayed.route(/press-motion/, async route => {
          await gate.promise;
          await route.continue();
        });
        await delayed.goto(server.url.href);
        await delayed.waitForFunction(() => window.groupFixture);
        const request = delayed.waitForRequest(/press-motion/);
        const rest = await delayed.evaluate(() => {
          const fixture = window.groupFixture;
          const rest = fixture.mount("factory", {});
          fixture.pointer("pointerdown", 7, 1);
          fixture.disableButton(1);
          return rest;
        });
        const url = (await request).url();
        await delayed.waitForFunction(() => window.groupFixture.pressTiming(1).finished, undefined, motionTimeout);
        const held = await delayed.evaluate(() => window.groupFixture.resting());
        assert.ok(held.moving, "the cue is still held before the chunk arrives");
        gate.resolve();
        const after = await delayed.evaluate(async url => {
          await import(url);
          await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
          return window.groupFixture.resting();
        }, url);
        assert.ok(!after.moving && after.box.buttons.every((button, index) =>
          Math.abs(button.width - rest.buttons[index].width) <= 0.5),
        "the disabled button must not keep the cue: " + JSON.stringify({ browserName, rest, held, after }));
      } finally {
        gate.resolve();
        await delayed.close();
      }
    });
    if (browserName === "chromium") {
      await check("delayed motion chunk: the first press animates on its first frame", async () => {
        const delayed = await browser.newPage({ viewport: { width: 1200, height: 600 } });
        await delayed.route(/press-motion/, async route => { await Bun.sleep(1200); await route.continue(); });
        await delayed.goto(server.url.href);
        await delayed.waitForFunction(() => window.groupFixture);
        try {
          await delayed.evaluate(() => window.groupFixture.mount("factory", {}));
          await delayed.evaluate(() => window.groupFixture.start());
          await press(delayed, 0);
          await Bun.sleep(120);
          const frames = await delayed.evaluate(() => window.groupFixture.stop());
          const down = frames.findIndex(frame => frame.phase === "pointerdown");
          assert.ok(down >= 0, "the press was recorded");
          const firstFrame = frames.slice(down + 1).find(frame => frame.phase === "frame");
          assert.ok(firstFrame, "a frame followed the press");
          assert.ok(typeof firstFrame.animationTimes[0] === "number",
            `the first press must animate on its first frame while the chunk loads; frames ${describeFrames(frames)}`);
        } finally {
          await delayed.mouse.up().catch(() => undefined);
          await delayed.close();
        }
      });
      await check("delayed motion chunk at zoom: the first-frame cue keeps the local widths", async () => {
        const delayed = await browser.newPage({ viewport: { width: 1200, height: 600 } });
        await delayed.route(/press-motion/, async route => { await Bun.sleep(1200); await route.continue(); });
        await delayed.goto(server.url.href);
        await delayed.waitForFunction(() => window.groupFixture);
        try {
          const rest = await delayed.evaluate(() => window.groupFixture.mount("factory", { zoom: 0.84109 }));
          await delayed.evaluate(() => window.groupFixture.start());
          await press(delayed, 0);
          await Bun.sleep(120);
          const frames = await delayed.evaluate(() => window.groupFixture.stop());
          const down = frames.findIndex(frame => frame.phase === "pointerdown");
          assert.ok(down >= 0, "the press was recorded");
          const firstFrame = frames.slice(down + 1).find(frame => frame.phase === "frame");
          assert.ok(firstFrame, "a frame followed the press");
          assert.ok(typeof firstFrame.animationTimes[0] === "number",
            `the press must animate on its first frame; frames ${describeFrames(frames)}`);
          assert.ok(firstFrame.buttons[0].width >= rest.buttons[0].width - 2,
            `the cue must keep zoomed-page widths local (rest ${rest.buttons[0].width}, first frame ${firstFrame.buttons[0].width})`);
        } finally {
          await delayed.mouse.up().catch(() => undefined);
          await delayed.close();
        }
      });
      await check("6× CPU throttling", async () => {
        const session = await page.context().newCDPSession(page);
        try {
          await session.send("Emulation.setCPUThrottlingRate", { rate: 6 });
          await rapid(page, "factory", {}, 16);
        } finally { await session.detach(); }
      });
    }
    console.log(`${browserName}: ${passed} / ${passed + failures.length} cases passed`);
  } finally { await browser.close(); }
  if (failures.length) throw new Error(failures.join("\n"));
  console.log("Coupled release passed in Chromium, Firefox and WebKit.");
});
