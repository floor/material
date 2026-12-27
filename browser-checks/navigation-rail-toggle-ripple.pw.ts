// browser-checks/navigation-rail-toggle-ripple.pw.ts
//
// #2299: the navigation rail's menu button swaps only its icon when expanding
// or collapsing; the ripple wave stays connected, is held while pressed at 10%
// total coverage in on-surface-variant (currentColor), hands over to the steady
// 10% layer when held past the wave's end, and fades out after release without
// exceeding 10% on drag-out or re-entering hover mid-fade.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { compileString, Logger } from "sass";
import type { NavigationRailComponent, NavigationRailConfig } from "../src/components/navigation-rail/types";
import { engines, expect, test, type Page } from "./fixtures";

engines("chromium", "firefox", "webkit");

type FixtureWindow = Window & {
  createNavigationRail: (config?: NavigationRailConfig) => NavigationRailComponent;
  __rail?: NavigationRailComponent;
  __wave?: Element | null;
  __iconBefore?: string;
  __focusBeforeClick?: Element | null;
};

const root = resolve(import.meta.dir, "..");
const compile = (source: string): string =>
  compileString(`@use "${source}";`, { loadPaths: [resolve(root, "src/styles")], style: "compressed", logger: Logger.silent }).css;

let js: string;
let theme: string;
let railCss: string;

test.beforeAll(async () => {
  theme = compile("themes/baseline");
  railCss = compile("components/navigation-rail");
  const virtualEntry = "rail-toggle-ripple-entry.ts";
  const bundle = await Bun.build({
    entrypoints: [virtualEntry],
    target: "browser",
    format: "iife",
    plugins: [{
      name: "rail-toggle-ripple-fixture",
      setup(build) {
        build.onResolve({ filter: /^rail-toggle-ripple-entry\.ts$/ }, () => ({ path: virtualEntry, namespace: "rail-toggle-ripple" }));
        build.onLoad({ filter: /.*/, namespace: "rail-toggle-ripple" }, () => ({
          contents: `
            import createNavigationRail from ${JSON.stringify(resolve(root, "src/components/navigation-rail/index.ts"))};
            Object.assign(window, { createNavigationRail });
          `,
          loader: "ts",
        }));
      },
    }],
  });
  assert(bundle.success, String(bundle.logs));
  js = (await bundle.outputs[0]!.text()).replaceAll("\u0000", "\\u0000");
});

const openPage = async (page: Page): Promise<void> => {
  await page.setContent('<!doctype html><html lang="en" data-theme="baseline"><body style="margin:0;padding:16px"><div id="stage"></div></body></html>');
  await page.addStyleTag({ content: theme });
  await page.addStyleTag({ content: railCss });
  await page.addScriptTag({ content: js });
};

const mountRail = async (
  page: Page,
  opts: { layout: "standard" | "modal"; expanded: boolean; mode?: "light" | "dark"; ripple?: boolean; hideWhenCollapsed?: boolean },
): Promise<[number, number, number]> => {
  return page.evaluate(({ layout, expanded, mode, ripple, hideWhenCollapsed }) => {
    document.documentElement.dataset.themeMode = mode ?? "light";
    const w = window as unknown as FixtureWindow;
    w.__rail?.destroy();
    const stage = document.querySelector("#stage")!;
    stage.replaceChildren();
    const rail = w.createNavigationRail({
      layout,
      expanded,
      ripple: ripple ?? true,
      hideWhenCollapsed: hideWhenCollapsed ?? false,
      showToggle: true,
      items: [
        { id: "inbox", label: "Inbox", icon: '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>', active: true },
        { id: "sent", label: "Sent", icon: '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>' },
      ],
    });
    w.__rail = rail;
    stage.append(rail.element);
    const probe = document.createElement("span");
    probe.style.color = "var(--mtrl-sys-color-on-surface-variant)";
    document.body.append(probe);
    const raw = getComputedStyle(probe).color;
    probe.remove();
    const nums = raw.match(/[\d.]+/g)!.map(Number);
    return [nums[0]!, nums[1]!, nums[2]!] as [number, number, number];
  }, opts);
};

const waitWavesCleared = async (page: Page): Promise<void> => {
  await page.waitForFunction(() => document.querySelectorAll(".mtrl-navigation-rail__toggle .mtrl-navigation-rail__ripple").length === 0, null, { timeout: 2500 });
};

const toggleBox = async (page: Page) => {
  const box = await page.locator(".mtrl-navigation-rail__toggle").boundingBox();
  assert(box, "menu button has no box");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};

const readPaint = (page: Page, finishTransitions = true) =>
  page.evaluate((finish) => {
    const parseColor = (cssColor: string): { rgb: [number, number, number]; alpha: number } => {
      if (cssColor.startsWith("color(srgb")) {
        const nums = cssColor.match(/[\d.]+/g)!.map(Number);
        return {
          rgb: [Math.round(nums[0]! * 255), Math.round(nums[1]! * 255), Math.round(nums[2]! * 255)],
          alpha: nums.length > 3 ? nums[3]! : 1,
        };
      }
      const nums = cssColor.match(/[\d.]+/g)!.map(Number);
      return {
        rgb: [nums[0]!, nums[1]!, nums[2]!],
        alpha: nums.length > 3 ? nums[3]! : 1,
      };
    };
    const toggle = document.querySelector<HTMLButtonElement>(".mtrl-navigation-rail__toggle")!;
    const wave = toggle.querySelector<HTMLElement>(".mtrl-navigation-rail__ripple");
    if (finish) {
      for (const anim of toggle.getAnimations({ subtree: true })) {
        if (anim instanceof CSSTransition) anim.finish();
      }
    }
    const base = getComputedStyle(toggle, "::after");
    const ink = wave ? getComputedStyle(wave) : null;
    const iconColor = parseColor(getComputedStyle(toggle).color);
    const layerColor = parseColor(base.backgroundColor);
    const waveColor = ink ? parseColor(ink.backgroundColor) : null;
    const layer = Number(base.opacity) * layerColor.alpha;
    const waveAlpha = ink && waveColor ? Number(ink.opacity) * waveColor.alpha : 0;
    return {
      active: toggle.matches(":active"),
      hasWave: Boolean(wave),
      iconRgb: iconColor.rgb,
      layer,
      layerRgb: layerColor.rgb,
      baseTransitionDuration: base.transitionDuration,
      waveTransitionProperty: ink?.transitionProperty,
      waveAlpha,
      waveRgb: waveColor?.rgb ?? null,
      composite: 1 - (1 - layer) * (1 - waveAlpha),
    };
  }, finishTransitions);

const assertSameRgb = (actual: [number, number, number] | null, expected: [number, number, number], label: string) => {
  assert(actual !== null, `${label}: missing color`);
  for (let i = 0; i < 3; i += 1) {
    assert(Math.abs(actual[i]! - expected[i]!) <= 1, `${label}: rgb(${actual.join(",")}) != rgb(${expected.join(",")})`);
  }
};

test("navigation rail menu button keeps and holds its ripple on pointer and keyboard", async ({ page }) => {
  await openPage(page);

  for (const layout of ["standard", "modal"] as const) {
    const initialStates: boolean[] = layout === "standard" ? [false, true] : [true];
    for (const startExpanded of initialStates) {
      const expectedRgb = await mountRail(page, { layout, expanded: startExpanded });
      const nextExpanded = !startExpanded;

      // 1. Pointer press, hold, release. Engines can move focus on pointerdown.
      if (layout === "standard") {
        await page.evaluate(() => document.querySelector<HTMLButtonElement>(".mtrl-navigation-rail__toggle")!.focus());
      }
      const pt = await toggleBox(page);
      await page.mouse.move(pt.x, pt.y);
      await page.mouse.down();

      await page.evaluate(() => {
        const w = window as unknown as FixtureWindow;
        const toggle = document.querySelector<HTMLButtonElement>(".mtrl-navigation-rail__toggle")!;
        w.__wave = toggle.querySelector<HTMLElement>(".mtrl-navigation-rail__ripple");
        w.__iconBefore = toggle.querySelector("svg")?.outerHTML ?? "";
        w.__focusBeforeClick = undefined;
        toggle.addEventListener("click", () => { w.__focusBeforeClick = document.activeElement; }, { once: true });
      });
      const held = await readPaint(page);
      expect(held.hasWave, `${layout} start=${startExpanded}: wave created on pointerdown`).toBe(true);
      expect(held.active, `${layout} start=${startExpanded}: toggle is :active while held`).toBe(true);
      assertSameRgb(held.iconRgb, expectedRgb, `${layout} icon color`);
      assertSameRgb(held.layerRgb, expectedRgb, `${layout} layer color`);
      if (held.waveAlpha > 0) assertSameRgb(held.waveRgb, expectedRgb, `${layout} wave color`);
      assert(Math.abs(held.composite - 0.1) < 0.002, `${layout}: composite while held (${held.composite}) should be 0.10`);

      await page.mouse.up();

      const afterPointer = await page.evaluate(() => {
        const w = window as unknown as FixtureWindow;
        const toggle = document.querySelector<HTMLButtonElement>(".mtrl-navigation-rail__toggle")!;
        const wave = toggle.querySelector<HTMLElement>(".mtrl-navigation-rail__ripple");
        const iconAfter = toggle.querySelector("svg")?.outerHTML ?? "";
        return {
          sameWave: Boolean(w.__wave && wave === w.__wave && w.__wave.isConnected),
          iconChanged: iconAfter !== "" && iconAfter !== w.__iconBefore,
          ariaExpanded: toggle.getAttribute("aria-expanded"),
          ariaLabel: toggle.getAttribute("aria-label"),
          focusUnchanged: document.activeElement === w.__focusBeforeClick,
        };
      });
      expect(afterPointer.iconChanged, `${layout} pointer: icon swapped`).toBe(true);
      expect(afterPointer.ariaExpanded, `${layout} pointer: aria-expanded`).toBe(String(nextExpanded));
      expect(afterPointer.ariaLabel, `${layout} pointer: aria-label`).toBe(nextExpanded ? "Collapse navigation" : "Expand navigation");
      if (layout === "standard") {
        expect(afterPointer.sameWave, `${layout} pointer start=${startExpanded}: exact same wave stayed connected after icon swap`).toBe(true);
        expect(afterPointer.focusUnchanged, `${layout} pointer: icon swap preserved focus at click`).toBe(true);
      }
      await waitWavesCleared(page);

      // 2. Keyboard activation (Enter) on standard rail (strict focus retention)
      if (layout === "standard") {
        await page.evaluate(() => {
          const w = window as unknown as FixtureWindow;
          const toggle = document.querySelector<HTMLButtonElement>(".mtrl-navigation-rail__toggle")!;
          toggle.focus();
          w.__iconBefore = toggle.querySelector("svg")?.outerHTML ?? "";
        });
        await page.keyboard.press("Enter");
        const afterKey = await page.evaluate(() => {
          const w = window as unknown as FixtureWindow;
          const toggle = document.querySelector<HTMLButtonElement>(".mtrl-navigation-rail__toggle")!;
          const wave = toggle.querySelector<HTMLElement>(".mtrl-navigation-rail__ripple");
          const iconAfter = toggle.querySelector("svg")?.outerHTML ?? "";
          return {
            hasWave: Boolean(wave && wave.isConnected),
            iconChanged: iconAfter !== "" && iconAfter !== w.__iconBefore,
            ariaExpanded: toggle.getAttribute("aria-expanded"),
            ariaLabel: toggle.getAttribute("aria-label"),
            focused: document.activeElement === toggle,
          };
        });
        expect(afterKey.hasWave, `standard keyboard start=${nextExpanded}: wave stayed connected after icon swap`).toBe(true);
        expect(afterKey.iconChanged, `standard keyboard: icon swapped`).toBe(true);
        expect(afterKey.ariaExpanded, `standard keyboard: aria-expanded`).toBe(String(startExpanded));
        expect(afterKey.ariaLabel, `standard keyboard: aria-label`).toBe(startExpanded ? "Collapse navigation" : "Expand navigation");
        expect(afterKey.focused, `standard keyboard: toggle kept focus`).toBe(true);
        await waitWavesCleared(page);
      }
    }
  }

  // 3. Quick repeated clicks leave no waves behind once settled
  await mountRail(page, { layout: "standard", expanded: false });
  const pt = await toggleBox(page);
  for (let i = 0; i < 5; i += 1) {
    await page.mouse.click(pt.x, pt.y);
  }
  await waitWavesCleared(page);
  expect(await page.locator(".mtrl-navigation-rail__toggle .mtrl-navigation-rail__ripple").count()).toBe(0);
});

test("navigation rail menu button holds 10% in on-surface-variant across hold, drag, hover re-entry, Space, hide and destroy", async ({ page }) => {
  await openPage(page);

  for (const mode of ["light", "dark"] as const) {
    // A. Held 1.5 s: wave ends and steady ::after takes over at 10% in currentColor
    const expectedRgb = await mountRail(page, { layout: "standard", expanded: false, mode, ripple: true });
    const pt = await toggleBox(page);
    await page.mouse.move(pt.x, pt.y);
    await page.mouse.down();
    const duringWave = await readPaint(page);
    expect(duringWave.hasWave, `${mode} hold: wave present initially`).toBe(true);
    assertSameRgb(duringWave.layerRgb, expectedRgb, `${mode} hold layer color`);
    assertSameRgb(duringWave.waveRgb, expectedRgb, `${mode} hold wave color`);
    assert(Math.abs(duringWave.composite - 0.1) < 0.002, `${mode} hold initial composite ${duringWave.composite} != 0.10`);

    await page.waitForTimeout(1500);
    const afterLongHold = await readPaint(page);
    expect(afterLongHold.active, `${mode} 1.5s hold: still :active`).toBe(true);
    expect(afterLongHold.hasWave, `${mode} 1.5s hold: wave removed`).toBe(false);
    assertSameRgb(afterLongHold.layerRgb, expectedRgb, `${mode} 1.5s hold layer color`);
    assert(Math.abs(afterLongHold.layer - 0.1) < 0.002, `${mode} 1.5s hold: steady layer must stay at 0.10 (got ${afterLongHold.layer})`);
    await page.mouse.up();

    // B. ripple: false holds 10% in on-surface-variant with no wave
    await mountRail(page, { layout: "standard", expanded: false, mode, ripple: false });
    const noRipplePt = await toggleBox(page);
    await page.mouse.move(noRipplePt.x, noRipplePt.y);
    await page.mouse.down();
    const noRipple = await readPaint(page);
    expect(noRipple.hasWave, `${mode} ripple:false: no wave`).toBe(false);
    assertSameRgb(noRipple.layerRgb, expectedRgb, `${mode} ripple:false layer color`);
    assert(Math.abs(noRipple.layer - 0.1) < 0.002, `${mode} ripple:false: steady layer must be 0.10 (got ${noRipple.layer})`);
    await page.mouse.up();

    // C. Reduced motion holds 10% in on-surface-variant with no wave
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mountRail(page, { layout: "standard", expanded: false, mode, ripple: true });
    const rmPt = await toggleBox(page);
    await page.mouse.move(rmPt.x, rmPt.y);
    await page.mouse.down();
    const reduced = await readPaint(page);
    expect(reduced.hasWave, `${mode} reduced-motion: no wave`).toBe(false);
    assertSameRgb(reduced.layerRgb, expectedRgb, `${mode} reduced-motion layer color`);
    assert(Math.abs(reduced.layer - 0.1) < 0.002, `${mode} reduced-motion: steady layer must be 0.10 (got ${reduced.layer})`);
    await page.mouse.up();
    await page.emulateMedia({ reducedMotion: "no-preference" });
  }

  // D. Drag out while pressed AND reverse path (release outside, re-enter hover mid-fade):
  // composite must never exceed 10% in either direction.
  await mountRail(page, { layout: "standard", expanded: false, mode: "light", ripple: true });
  const dragPt = await toggleBox(page);
  await page.mouse.move(dragPt.x, dragPt.y);
  await page.mouse.down();
  await page.mouse.move(dragPt.x + 200, dragPt.y + 200);
  const dragged = await readPaint(page, false);
  expect(dragged.hasWave, "drag out: wave still live").toBe(true);
  expect(dragged.layer, "drag out: ::after snapped to 0 immediately").toBe(0);
  expect(dragged.baseTransitionDuration, "drag out: no ::after opacity transition while wave lives").toBe("0s");
  assert(dragged.composite <= 0.102, `drag out: composite ${dragged.composite} must not exceed 0.10`);

  // Release outside, immediately re-enter hover while wave is still fading
  await page.mouse.up();
  await page.mouse.move(dragPt.x, dragPt.y);
  const reentered = await readPaint(page, false);
  expect(reentered.hasWave, "re-enter hover: wave still fading").toBe(true);
  expect(reentered.baseTransitionDuration, "re-enter hover: no ::after opacity transition while wave lives").toBe("0s");
  expect(reentered.waveTransitionProperty, "re-enter hover: only wave opacity transitions, so its tint follows hover immediately").toBe("opacity");
  assert(reentered.composite <= 0.101, `re-enter hover mid-fade: composite ${reentered.composite} must not exceed 0.10 (layer=${reentered.layer}, waveAlpha=${reentered.waveAlpha})`);
  await waitWavesCleared(page);

  // E. Space held 625 ms keeps 10% like a held pointer
  await mountRail(page, { layout: "standard", expanded: false, mode: "light", ripple: true });
  await page.evaluate(() => document.querySelector<HTMLButtonElement>(".mtrl-navigation-rail__toggle")!.focus());
  await page.keyboard.down(" ");
  await page.waitForTimeout(625);
  const spaceHeld = await readPaint(page);
  assert(Math.abs(spaceHeld.composite - 0.1) < 0.002, `Space held 625 ms: composite ${spaceHeld.composite} should be 0.10`);
  await page.keyboard.up(" ");
  await waitWavesCleared(page);

  // F. Modal rail and hideWhenCollapsed clear toggle waves on hide so reopen never replays a stale wave
  for (const cfg of [
    { layout: "modal" as const, hideWhenCollapsed: false },
    { layout: "standard" as const, hideWhenCollapsed: true },
  ]) {
    await mountRail(page, { layout: cfg.layout, expanded: true, hideWhenCollapsed: cfg.hideWhenCollapsed });
    await page.evaluate(() => document.querySelector<HTMLButtonElement>(".mtrl-navigation-rail__toggle")!.focus());
    await page.keyboard.press("Enter");
    expect(await page.locator(".mtrl-navigation-rail__toggle .mtrl-navigation-rail__ripple").count(), `${cfg.layout} hideWhenCollapsed=${cfg.hideWhenCollapsed}: waves cleared on hide`).toBe(0);
    await page.evaluate(() => (window as unknown as FixtureWindow).__rail!.expand());
    expect(await page.locator(".mtrl-navigation-rail__toggle .mtrl-navigation-rail__ripple").count(), `${cfg.layout} hideWhenCollapsed=${cfg.hideWhenCollapsed}: no stale wave on reopen`).toBe(0);
  }

  // G. destroy() removes key/blur listeners and clears data-pressed on a retained toggle button
  await mountRail(page, { layout: "standard", expanded: false, mode: "light", ripple: true });
  const retainedPressed = await page.evaluate(() => {
    const w = window as unknown as FixtureWindow;
    const toggle = document.querySelector<HTMLButtonElement>(".mtrl-navigation-rail__toggle")!;
    toggle.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
    const beforeDestroy = toggle.hasAttribute("data-pressed");
    w.__rail!.destroy();
    const afterDestroy = toggle.hasAttribute("data-pressed");
    toggle.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
    const afterKey = toggle.hasAttribute("data-pressed");
    return { beforeDestroy, afterDestroy, afterKey };
  });
  expect(retainedPressed.beforeDestroy, "keydown sets data-pressed before destroy").toBe(true);
  expect(retainedPressed.afterDestroy, "destroy clears data-pressed").toBe(false);
  expect(retainedPressed.afterKey, "keydown after destroy does not write data-pressed").toBe(false);
});

test("an ancestor's data-pressed does not end a destination's residual fade", async ({ page }) => {
  await openPage(page);
  await mountRail(page, { layout: "standard", expanded: false });
  const kept = await page.evaluate(() => {
    document.querySelector("#stage")!.setAttribute("data-pressed", "");
    const destination = document.querySelector(".mtrl-navigation-rail__item")!;
    destination.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
    const wave = destination.querySelector<HTMLElement>(".mtrl-navigation-rail__ripple")!;
    wave.style.transition = "none";
    wave.style.opacity = "0.05";
    wave.dispatchEvent(new Event("animationend", { bubbles: true }));
    return wave.isConnected;
  });
  expect(kept).toBe(true);
});
