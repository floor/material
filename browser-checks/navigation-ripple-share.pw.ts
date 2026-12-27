// browser-checks/navigation-ripple-share.pw.ts
//
// #1431: the navigation bar and the navigation rail share one ripple
// implementation (src/core/navigation/ripple.ts) and the rail's module is a
// plain re-export. This check is the browser-side regression evidence for the
// share, in Chromium, Firefox and WebKit: mouse, touch and keyboard presses
// on both components mount a wave at the measured geometry and remove it
// again, an animationcancel removes it, twenty quick bar presses leave no
// wave behind, reduced motion mounts none, a held rail toggle keeps the #2299
// behaviour (pressed at animationend the wave is removed and the steady
// layer takes over; released mid-fade the wave stays until its transition
// ends), and destroy() detaches the listeners and the waves.
import assert from "node:assert/strict";
import type { NavigationBarComponent, NavigationBarConfig } from "../src/components/navigation-bar/types";
import type { NavigationRailComponent, NavigationRailConfig } from "../src/components/navigation-rail/types";
import { settle } from "../scripts/browser-settle";
import type { Engine } from "../scripts/conformance/measure";
import { createSpecHarness } from "./harness";
import { engines, test, type Page } from "./fixtures";

engines("chromium", "firefox", "webkit");

type Fixture = Window & {
  mtrl: {
    createNavigationBar(config: NavigationBarConfig): NavigationBarComponent;
    createNavigationRail(config: NavigationRailConfig): NavigationRailComponent;
  };
  bar?: NavigationBarComponent;
  rail?: NavigationRailComponent;
};

const ICON = '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>';
const BAR = "mtrl-navigation-bar";
const RAIL = "mtrl-navigation-rail";

const mountBar = (page: Page): Promise<void> =>
  page.evaluate((icon) => {
    const w = window as unknown as Fixture;
    w.bar?.destroy();
    w.rail?.destroy();
    w.bar = w.mtrl.createNavigationBar({
      ariaLabel: "Main",
      ripple: true,
      items: [
        { id: "home", label: "Home", icon, active: true },
        { id: "search", label: "Search", icon },
      ],
    });
    document.querySelector("#mount")!.replaceChildren(w.bar.element);
  }, ICON);

const mountRail = (page: Page): Promise<void> =>
  page.evaluate((icon) => {
    const w = window as unknown as Fixture;
    w.bar?.destroy();
    w.rail?.destroy();
    w.rail = w.mtrl.createNavigationRail({
      expanded: false,
      ripple: true,
      showToggle: true,
      items: [
        { id: "inbox", label: "Inbox", icon, active: true },
        { id: "sent", label: "Sent", icon },
      ],
    });
    document.querySelector("#mount")!.replaceChildren(w.rail.element);
  }, ICON);

interface WaveReading {
  present: boolean;
  hostIsIndicator?: boolean;
  width?: number;
  left?: number;
  top?: number;
  /** 2 * max(host width, host height): the size a press measures at zoom 1. */
  expectedSize?: number;
  /** Where the wave's centre should sit, relative to the host's top-left. */
  expectedCenterX?: number;
  expectedCenterY?: number;
}

/** Read the item's wave and the geometry it should have, in one layout pass. */
const readWave = (page: Page, prefix: string, itemIndex: number, point?: { x: number; y: number }): Promise<WaveReading> =>
  page.evaluate(({ prefix, itemIndex, point }) => {
    const item = document.querySelectorAll<HTMLElement>(`.${prefix}__item`)[itemIndex];
    if (!item) return { present: false };
    const indicator = item.querySelector<HTMLElement>(`.${prefix}__indicator`);
    const host = indicator ?? item;
    const wave = host.querySelector<HTMLElement>(`.${prefix}__ripple`);
    if (!wave) return { present: false };
    const bounds = host.getBoundingClientRect();
    const size = Math.max(bounds.width, bounds.height) * 2;
    return {
      present: true,
      hostIsIndicator: indicator != null,
      width: parseFloat(wave.style.width),
      left: parseFloat(wave.style.left),
      top: parseFloat(wave.style.top),
      expectedSize: size,
      expectedCenterX: point ? point.x - bounds.left : bounds.width / 2,
      expectedCenterY: point ? point.y - bounds.top : bounds.height / 2,
    };
  }, { prefix, itemIndex, point });

const waveCount = (page: Page, prefix: string): Promise<number> =>
  page.evaluate((p) => document.querySelectorAll(`.${p}__ripple`).length, prefix);

/** Press the element's centre with the pointer; returns the pointer position. */
const pointerDownOn = async (page: Page, selector: string): Promise<{ x: number; y: number }> => {
  const box = await page.locator(selector).boundingBox();
  assert(box, `${selector} has no box`);
  const point = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  await page.mouse.move(point.x, point.y);
  await page.mouse.down();
  return point;
};

/**
 * Finish only the waves' CSS animations (not their opacity transition), so
 * the animationend handler runs while a released wave is still fading, then
 * let two frames pass for the event to be delivered.
 */
const finishWaveAnimations = (page: Page, prefix: string): Promise<void> =>
  page.evaluate(async (p) => {
    for (const wave of document.querySelectorAll<HTMLElement>(`.${p}__ripple`)) {
      for (const animation of wave.getAnimations()) {
        if (!(animation instanceof CSSTransition)) animation.finish();
      }
    }
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  }, prefix);

/** Cancel every wave animation, firing animationcancel. */
const cancelWaveAnimations = (page: Page, prefix: string): Promise<void> =>
  page.evaluate(async (p) => {
    for (const wave of document.querySelectorAll<HTMLElement>(`.${p}__ripple`)) {
      for (const animation of wave.getAnimations()) animation.cancel();
    }
    await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
  }, prefix);

const frames = (page: Page): Promise<void> =>
  page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

/** A mounted wave has the measured size and is centred on the press point. */
const geometryOk = (wave: WaveReading): boolean =>
  wave.present === true && wave.hostIsIndicator === true
  && Math.abs(wave.width! - wave.expectedSize!) <= 0.5
  && Math.abs(wave.left! + wave.width! / 2 - wave.expectedCenterX!) <= 0.5
  && Math.abs(wave.top! + wave.width! / 2 - wave.expectedCenterY!) <= 0.5;

const geometryDetail = (wave: WaveReading): string =>
  `present=${wave.present} hostIsIndicator=${wave.hostIsIndicator} width=${wave.width} expected=${wave.expectedSize} centre=(${wave.left! + wave.width! / 2}, ${wave.top! + wave.width! / 2}) expectedCentre=(${wave.expectedCenterX}, ${wave.expectedCenterY})`;

test("navigation bar and rail share one ripple implementation", async ({ launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const failures: string[] = [];
  let cases = 0;
  const check = (label: string, condition: boolean, detail: string): void => {
    cases += 1;
    const line = `${engine} ${label}: ${condition ? "PASS" : "FAIL"} | ${detail}`;
    console.log(line);
    if (!condition) failures.push(line);
  };
  const browser = await launchBrowser();
  const harness = await createSpecHarness({ component: "navigation-rail", packageEntry: true, engine }, browser);
  const { page } = harness;

  try {
    // A. Bar, mouse: the wave is mounted at the pointer with the measured
    //    size, and a held press removes it at animationend (the steady layer
    //    takes over).
    await mountBar(page);
    const barPoint = await pointerDownOn(page, `.${BAR}__item[data-id='search']`);
    let wave = await readWave(page, BAR, 1, barPoint);
    check("bar mouse mounts a wave at the pointer", geometryOk(wave), geometryDetail(wave));
    await finishWaveAnimations(page, BAR);
    wave = await readWave(page, BAR, 1, barPoint);
    check("bar held press removes the wave at animationend", !wave.present, `present=${wave.present}`);
    await page.mouse.up();
    await settle(page, { target: `.${BAR}__item[data-id='search']` });
    check("bar waves cleared after release", (await waveCount(page, BAR)) === 0, `waves=${await waveCount(page, BAR)}`);

    // B. Bar, keyboard: Space held on the focused item mounts a centred wave.
    await mountBar(page);
    await page.locator(`.${BAR}__item[data-id='search']`).focus();
    await page.keyboard.down(" ");
    wave = await readWave(page, BAR, 1);
    check("bar keyboard mounts a centred wave", geometryOk(wave), geometryDetail(wave));
    await page.keyboard.up(" ");
    await settle(page, { target: `.${BAR}__item[data-id='search']` });
    check("bar keyboard wave cleared after settle", (await waveCount(page, BAR)) === 0, `waves=${await waveCount(page, BAR)}`);

    // C. Rail, mouse released before the wave ends: the fade-keep guard
    //    (#2299) holds the wave at animationend and transitionend removes it.
    await mountRail(page);
    const railPoint = await pointerDownOn(page, `.${RAIL}__item >> nth=1`);
    wave = await readWave(page, RAIL, 1, railPoint);
    check("rail mouse mounts a wave at the pointer", geometryOk(wave), geometryDetail(wave));
    await page.mouse.up();
    await finishWaveAnimations(page, RAIL);
    wave = await readWave(page, RAIL, 1, railPoint);
    check("rail released wave is kept at animationend while fading", wave.present, `present=${wave.present}`);
    await settle(page, { target: `.${RAIL}__item >> nth=1` });
    check("rail fading wave removed at transitionend", (await waveCount(page, RAIL)) === 0, `waves=${await waveCount(page, RAIL)}`);

    // D. Rail, keyboard: Space held on the focused item mounts a centred wave.
    await mountRail(page);
    await page.locator(`.${RAIL}__item >> nth=1`).focus();
    await page.keyboard.down(" ");
    wave = await readWave(page, RAIL, 1);
    check("rail keyboard mounts a centred wave", geometryOk(wave), geometryDetail(wave));
    await page.keyboard.up(" ");
    await settle(page, { target: `.${RAIL}__item >> nth=1` });
    check("rail keyboard wave cleared after settle", (await waveCount(page, RAIL)) === 0, `waves=${await waveCount(page, RAIL)}`);

    // E. Reduced motion mounts no wave on either component.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mountBar(page);
    await pointerDownOn(page, `.${BAR}__item[data-id='search']`);
    await page.mouse.up();
    await mountRail(page);
    await pointerDownOn(page, `.${RAIL}__item >> nth=1`);
    await page.mouse.up();
    await page.locator(`.${RAIL}__item >> nth=1`).focus();
    await page.keyboard.press("Enter");
    await frames(page);
    const reducedBar = await waveCount(page, BAR);
    const reducedRail = await waveCount(page, RAIL);
    check("reduced motion mounts no wave", reducedBar === 0 && reducedRail === 0, `bar=${reducedBar} rail=${reducedRail}`);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await mountBar(page);
    await pointerDownOn(page, `.${BAR}__item[data-id='search']`);
    wave = await readWave(page, BAR, 1);
    check("motion restored mounts the wave again", wave.present, `present=${wave.present}`);
    await page.mouse.up();
    await settle(page);

    // F. Held rail toggle (#2299): Space held on the menu button sets
    //    data-pressed and mounts a wave; at animationend the pressed wave is
    //    removed (the steady layer takes over) and releasing clears data-pressed.
    await mountRail(page);
    await page.locator(`.${RAIL}__toggle`).focus();
    await page.keyboard.down(" ");
    await frames(page);
    const held = await page.evaluate((prefix) => {
      const toggle = document.querySelector<HTMLElement>(`.${prefix}__toggle`)!;
      return {
        pressed: toggle.hasAttribute("data-pressed"),
        waves: toggle.querySelectorAll(`.${prefix}__ripple`).length,
      };
    }, RAIL);
    check("held rail toggle sets data-pressed and mounts a wave", held.pressed && held.waves === 1,
      `pressed=${held.pressed} waves=${held.waves}`);
    await finishWaveAnimations(page, RAIL);
    const handedOver = await page.evaluate((prefix) => {
      const toggle = document.querySelector<HTMLElement>(`.${prefix}__toggle`)!;
      return {
        pressed: toggle.hasAttribute("data-pressed"),
        waves: toggle.querySelectorAll(`.${prefix}__ripple`).length,
      };
    }, RAIL);
    check("pressed rail toggle wave removed at animationend while held", handedOver.pressed && handedOver.waves === 0,
      `pressed=${handedOver.pressed} waves=${handedOver.waves}`);
    await page.keyboard.up(" ");
    await frames(page);
    const released = await page.evaluate((prefix) =>
      document.querySelector<HTMLElement>(`.${prefix}__toggle`)!.hasAttribute("data-pressed"), RAIL);
    check("released rail toggle clears data-pressed", !released, `pressed=${released}`);
    await settle(page);

    // G. Cancel: cancelling a held bar wave's animation removes it at once.
    await mountBar(page);
    await pointerDownOn(page, `.${BAR}__item[data-id='search']`);
    wave = await readWave(page, BAR, 1);
    check("bar wave present before cancel", wave.present, `present=${wave.present}`);
    await cancelWaveAnimations(page, BAR);
    check("animationcancel removes the held bar wave", (await waveCount(page, BAR)) === 0, `waves=${await waveCount(page, BAR)}`);
    await page.mouse.up();
    await settle(page);

    // H. Twenty quick bar presses leave no wave behind: a bar wave's opacity
    //    is animation-driven to 0, so the fade-keep guard never holds one,
    //    and with no opacity transition no transitionend ever removes a
    //    wrongly kept wave either — a kept wave would linger and be counted.
    await mountBar(page);
    const barBox = await page.locator(`.${BAR}__item[data-id='search']`).boundingBox();
    assert(barBox, "bar item has no box");
    for (let i = 0; i < 20; i++) {
      await page.mouse.move(barBox.x + barBox.width / 2, barBox.y + barBox.height / 2);
      await page.mouse.down();
      await page.mouse.up();
    }
    await settle(page, { target: `.${BAR}__item[data-id='search']` });
    const after20 = await waveCount(page, BAR);
    check("bar leaves no wave after 20 quick presses", after20 === 0, `waves=${after20}`);

    // I. Touch: a tap on a bar item and a rail item mounts and then clears a
    //    wave. Runs in a hasTouch context on the harness's own page URL.
    const touchContext = await browser.newContext({ hasTouch: true, viewport: { width: 900, height: 600 } });
    const touchPage = await touchContext.newPage();
    try {
      await touchPage.goto(harness.url);
      await touchPage.waitForFunction(() => (window as unknown as { __ready?: boolean }).__ready === true);
      await mountBar(touchPage);
      const touchBarBox = await touchPage.locator(`.${BAR}__item[data-id='search']`).boundingBox();
      assert(touchBarBox, "bar item has no box on the touch page");
      await touchPage.touchscreen.tap(touchBarBox.x + touchBarBox.width / 2, touchBarBox.y + touchBarBox.height / 2);
      const barTapWave = await readWave(touchPage, BAR, 1);
      check("bar touch tap mounts a wave", barTapWave.present, `present=${barTapWave.present}`);
      await settle(touchPage, { target: `.${BAR}__item[data-id='search']` });
      check("bar touch wave cleared after settle", (await waveCount(touchPage, BAR)) === 0, `waves=${await waveCount(touchPage, BAR)}`);
      await mountRail(touchPage);
      const touchRailBox = await touchPage.locator(`.${RAIL}__item >> nth=1`).boundingBox();
      assert(touchRailBox, "rail item has no box on the touch page");
      await touchPage.touchscreen.tap(touchRailBox.x + touchRailBox.width / 2, touchRailBox.y + touchRailBox.height / 2);
      const railTapWave = await readWave(touchPage, RAIL, 1);
      check("rail touch tap mounts a wave", railTapWave.present, `present=${railTapWave.present}`);
      await settle(touchPage, { target: `.${RAIL}__item >> nth=1` });
      check("rail touch wave cleared after settle", (await waveCount(touchPage, RAIL)) === 0, `waves=${await waveCount(touchPage, RAIL)}`);
    } finally {
      await touchContext.close();
    }

    // J. destroy() removes the listeners and every wave: a press after
    //    destroy mounts nothing.
    await mountBar(page);
    const lifecycle = await page.evaluate((prefix) => {
      const w = window as unknown as Fixture;
      const root = document.querySelector(`.${prefix}`)!;
      const item = root.querySelectorAll<HTMLElement>(`.${prefix}__item`)[1];
      item.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
      const mounted = root.querySelectorAll(`.${prefix}__ripple`).length;
      w.bar!.destroy();
      const afterDestroy = root.querySelectorAll(`.${prefix}__ripple`).length;
      item.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientX: 10, clientY: 10 }));
      const afterPress = root.querySelectorAll(`.${prefix}__ripple`).length;
      return { mounted, afterDestroy, afterPress };
    }, BAR);
    check("bar wave mounted before destroy", lifecycle.mounted === 1, `waves=${lifecycle.mounted}`);
    check("destroy removes the wave and the press listener", lifecycle.afterDestroy === 0 && lifecycle.afterPress === 0,
      `afterDestroy=${lifecycle.afterDestroy} afterPress=${lifecycle.afterPress}`);
  } finally {
    await harness.close();
  }

  assert.equal(failures.length, 0, `navigation ripple share failures in ${engine}:\n${failures.join("\n")}`);
  console.log(`Navigation bar/rail shared ripple passed in ${engine} (${cases} cases).`);
});
