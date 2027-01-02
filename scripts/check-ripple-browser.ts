/** The ripple is the press: sample the painted press layers in Chromium. */
import assert from "node:assert/strict";
import type { Browser, Page } from "playwright";
import type createButton from "../src/components/button";
import type createButtonGroup from "../src/components/button-group";
import type createSplitButton from "../src/components/split-button";
import type { createFilterChip, createInputChip } from "../src/components/chips";

type RippleWindow = Window & {
  core: {
    createButton: typeof createButton;
    createButtonGroup: typeof createButtonGroup;
    createFilterChip: typeof createFilterChip;
    createInputChip: typeof createInputChip;
  };
  openers: { createSplitButton: typeof createSplitButton };
};
type Layers = { layer: number; waves: number[] };

// Chromium CDP can hold a real touch down. WebKit has no equivalent here.
export async function checkHeldTouch(browser: Browser, css: string, js: string): Promise<void> {
  const context = await browser.newContext({ hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  try {
    const page = await context.newPage();
    await page.setContent('<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><body></body>');
    await page.addStyleTag({ content: css });
    await page.addScriptTag({ content: js });
    await page.evaluate(() => {
      const { core } = window as unknown as RippleWindow;
      document.body.append(core.createButton({ text: "Press", variant: "filled" }).element);
    });
    const button = page.locator(".mtrl-button");
    const box = (await button.boundingBox())!;
    const session = await context.newCDPSession(page);
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart", touchPoints: [{ id: 1, x: box.x + box.width / 2, y: box.y + box.height / 2 }],
    });
    try {
      await page.waitForFunction(() => document.querySelector(".mtrl-ripple-wave.active:not(.fade-out)"));
      const held = await button.evaluate(node => ({
        hover: node.matches(":hover"),
        fineHover: matchMedia("(hover: hover) and (pointer: fine)").matches,
        layer: Number(getComputedStyle(node, "::before").opacity),
        wave: Number(getComputedStyle(node.querySelector(".mtrl-ripple-wave.active:not(.fade-out)")!).opacity),
      }));
      console.log("Chromium held touch", JSON.stringify(held));
      assert.equal(held.fineHover, false);
      assert.equal(held.layer, 0);
      assert.equal(held.wave, 0.1);
    } finally {
      await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    }
  } finally {
    await context.close();
  }
}

/**
 * The ripple paints the press over the existing hover layer. A chip's remove
 * button has no ripple and uses the static pressed layer instead.
 */
export async function checkRippleIsThePress(page: Page): Promise<void> {
  await page.evaluate(() => {
    const { core, openers } = window as unknown as RippleWindow;
    const host = document.createElement("div");
    host.id = "press-host";
    host.style.cssText = "display:flex; gap:24px; padding:24px";
    const buttons = document.createElement("div");
    buttons.style.cssText = "display:flex; flex-wrap:wrap; gap:12px; max-width:540px";
    for (const variant of ["filled", "tonal", "outlined", "elevated", "text"] as const) {
      for (const toggle of variant === "text" ? [false] : [false, true]) {
        const button = core.createButton({ text: variant, variant, toggle, selected: toggle });
        buttons.append(button.element);
      }
    }
    for (const kind of ["standard", "connected"] as const) {
      buttons.append(core.createButtonGroup({ kind, buttons: [{ text: "One" }, { text: "Two" }] }).element);
    }
    buttons.append(openers.createSplitButton({ text: "Save", trailingLabel: "More" }).element);
    const chip = core.createFilterChip({ label: "Press" });
    chip.element.id = "press-chip";
    const input = core.createInputChip({ label: "Ada" });
    input.element.id = "press-input";
    host.append(chip.element, input.element);
    buttons.id = "press-buttons";
    document.body.append(host);
    host.before(buttons);
  });
  // The layers of `root` (its pseudo-element `pseudo`) and the waves inside it, while
  // the real mouse holds `target` down.
  const pressed = async (target: string, root: string, pseudo: "::before" | "::after"): Promise<Layers> => {
    const box = (await page.locator(target).boundingBox())!;
    // Layers fade between states; sample once every transition has settled.
    const settled = () => page.waitForFunction(root => document.querySelector(root)!.getAnimations({ subtree: true }).length === 0, root);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await settled();
    await page.mouse.down();
    await settled();
    const layers = await page.evaluate(([root, pseudo]) => {
      const element = document.querySelector(root)!;
      return {
        layer: Number(getComputedStyle(element, pseudo).opacity),
        waves: [...element.querySelectorAll(".mtrl-ripple-wave:not(.fade-out)")].map(wave => Number(getComputedStyle(wave).opacity)),
      };
    }, [root, pseudo] as const);
    await page.mouse.up();
    return layers;
  };
  const hover = 0.08, press = 0.1;
  const buttons = page.locator("#press-buttons .mtrl-button");
  assert.equal(await buttons.count(), 15, "five variants, four toggles, two groups and both split halves");
  for (const button of await buttons.all()) {
    const name = await button.evaluate(node => node.className);
    await button.hover();
    await button.evaluate(node => {
      const samples: Layers[] = [];
      Object.assign(node, { samples });
      const sample = () => {
        const waves = [...node.querySelectorAll(".mtrl-ripple-wave.active:not(.fade-out)")];
        samples.push({
          layer: Number(getComputedStyle(node, "::before").opacity),
          waves: waves.map(wave => Number(getComputedStyle(wave).opacity)),
        });
      };
      // Capture before the ripple registers its release listener and starts fading.
      window.addEventListener("pointerdown", () => {
        let frame = 0;
        const read = () => { sample(); frame = requestAnimationFrame(read); };
        frame = requestAnimationFrame(read);
        window.addEventListener("pointerup", () => {
          cancelAnimationFrame(frame);
          sample();
        }, { capture: true, once: true });
      }, { capture: true, once: true });
    });
    await page.waitForFunction(node => getComputedStyle(node, "::before").opacity === "0.08", await button.elementHandle());
    await page.mouse.down();
    try {
      await page.waitForFunction(node =>
        (node as HTMLElement & { samples: Layers[] }).samples.length >= 3 &&
        !node.getAnimations({ subtree: true }).some(animation => animation.playState === "running" || animation.pending),
        await button.elementHandle());
    } finally {
      await page.mouse.up();
    }
    const samples = await button.evaluate(node => (node as HTMLElement & { samples: Layers[] }).samples);
    assert(samples.length >= 4, `${name}: three held frames and the release sample`);
    for (const sample of samples) {
      assert.deepEqual(sample, { layer: hover, waves: [press] }, `${name}: hover stays under the wave`);
    }
  }
  // The rectangular ::after hit area covers the first button's rounded corner
  // at (0, 0). Park beyond the 540px row, inside the viewport.
  const parkPointer = async () => {
    const x = await page.evaluate(() => {
      const x = document.documentElement.clientWidth - 1;
      const hit = document.elementFromPoint(x, 1);
      if (!hit || hit.closest("button, .mtrl-button")) throw new Error("Pointer parking point is not clear");
      return x;
    });
    await page.mouse.move(x, 1);
  };
  await parkPointer();
  const first = buttons.first();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  // Moving away and blurring can start a transition on the state layer.
  await page.waitForFunction(node =>
    !node.matches(":hover, :focus") &&
    !node.getAnimations({ subtree: true }).some(animation => animation.playState === "running" || animation.pending),
    await first.elementHandle());
  await first.evaluate(node => {
    node.dispatchEvent(new PointerEvent("pointerdown", { pointerId: 7, pointerType: "touch", isPrimary: true, bubbles: true }));
  });
  assert.deepEqual(await first.evaluate(node => ({
    layer: Number(getComputedStyle(node, "::before").opacity),
    wave: Number(getComputedStyle(node.querySelector(".mtrl-ripple-wave.active")!).opacity),
  })), { layer: 0, wave: press }, "a non-hovered touch paints just the wave");
  await first.evaluate(node => node.dispatchEvent(new PointerEvent("pointerup", {
    pointerId: 7, pointerType: "touch", isPrimary: true, bubbles: true,
  })));
  await page.keyboard.press("Tab");
  await first.focus();
  await page.waitForFunction(node => node.matches(":focus-visible") && getComputedStyle(node, "::before").opacity === "0.1",
    await first.elementHandle());
  await page.keyboard.down("Space");
  assert.deepEqual(await first.evaluate(node => ({
    layer: Number(getComputedStyle(node, "::before").opacity),
    waves: node.querySelectorAll(".mtrl-ripple-wave.active:not(.fade-out)").length,
  })), { layer: press, waves: 0 }, "keyboard press keeps visible focus without a pointer wave");
  await page.keyboard.up("Space");
  await page.evaluate(() => document.getElementById("press-buttons")!.remove());
  assert.deepEqual(await pressed("#press-chip .mtrl-chip__action", "#press-chip", "::after"), { layer: hover, waves: [press] },
    "a pressed chip paints the wave at 0.10 over its hover layer, and no static pressed layer");
  assert.deepEqual(await pressed("#press-input .mtrl-chip__remove", "#press-input", "::after"), { layer: press, waves: [] },
    "a pressed remove button, which has no ripple, keeps the static 0.10 pressed layer");
  await page.evaluate(() => document.getElementById("press-host")!.remove());
  await parkPointer();
}
