// Converted from scripts/check-navigation-rail-pressed-state.ts
import assert from "node:assert/strict";
import type { NavigationRailComponent, NavigationRailConfig } from "../src/components/navigation-rail/types";
import { settle } from "../scripts/browser-settle";
import type { Engine } from "../scripts/conformance/measure";
import { createSpecHarness } from "./harness";
import { engines, test } from "./fixtures";

type Fixture = {
  mtrl: { createNavigationRail(config: NavigationRailConfig): NavigationRailComponent };
  measuredRail?: NavigationRailComponent;
};

engines("chromium", "webkit");

test("navigation rail pressed state", async ({ launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const failures: string[] = [];
  const harness = await createSpecHarness({ component: "navigation-rail", engine }, await launchBrowser());
  const { page } = harness;

  try {
    for (const mode of ["light", "dark"] as const) {
      for (const expanded of [false, true]) {
        for (const ripple of [false, true]) {
          for (const selected of [false, true]) {
            const expected = await page.evaluate(({ mode, expanded, ripple }) => {
              document.documentElement.dataset.themeMode = mode;
              const fixture = window as unknown as Fixture;
              fixture.measuredRail?.destroy();
              fixture.measuredRail = fixture.mtrl.createNavigationRail({
                expanded,
                ripple,
                showToggle: false,
                items: ["Inbox", "Saved"].map(label => ({
                  id: label,
                  label,
                  icon: '<svg viewBox="0 0 24 24"><path d="M4 4h16v16H4z"/></svg>',
                  active: label === "Inbox",
                })),
              });
              document.querySelector("#mount")!.replaceChildren(fixture.measuredRail.element);
              const probe = document.createElement("span");
              probe.style.color = "var(--mtrl-sys-color-on-secondary-container)";
              document.body.append(probe);
              const color = getComputedStyle(probe).color;
              probe.remove();
              return color;
            }, { mode, expanded, ripple });
            const item = page.getByRole("button", { name: selected ? "Inbox" : "Saved" });
            const point = await item.locator(".mtrl-navigation-rail__indicator").boundingBox();
            assert(point, "The indicator should have a box");
            await page.mouse.move(point.x + point.width / 2, point.y + point.height / 2);
            await settle(page);
            await page.mouse.down();
            const paint = await item.evaluate((destination) => {
              const indicator = destination.querySelector(".mtrl-navigation-rail__indicator")!;
              const wave = indicator.querySelector(".mtrl-navigation-rail__ripple");
              const animation = wave?.getAnimations()[0];
              // Run the CSS transition to its held endpoint and sample the wave
              // halfway through its real expansion at the pointer position.
              for (const transition of indicator.getAnimations({ subtree: true })) {
                if (transition instanceof CSSTransition) transition.finish();
              }
              if (animation) {
                animation.pause();
                animation.currentTime = Number(animation.effect!.getTiming().duration) / 2;
              }
              const base = getComputedStyle(indicator, "::after");
              const ink = wave ? getComputedStyle(wave) : null;
              const layer = Number(base.opacity);
              const waveOpacity = Number(ink?.opacity ?? 0);
              return {
                active: destination.matches(":active"),
                selected: destination.getAttribute("aria-current") === "page",
                layer,
                layerColor: base.backgroundColor,
                wave: waveOpacity,
                waveColor: ink?.backgroundColor ?? null,
                composite: 1 - (1 - layer) * (1 - waveOpacity),
              };
            });
            const held = await item.evaluate(async (destination) => {
              const indicator = destination.querySelector(".mtrl-navigation-rail__indicator")!;
              const finished = indicator.querySelector(".mtrl-navigation-rail__ripple")?.getAnimations()[0];
              if (finished) {
                finished.finish();
                await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
              }
              return Number(getComputedStyle(indicator, "::after").opacity);
            });
            await page.mouse.up();
            const pass = paint.active && paint.selected === selected &&
              paint.layerColor === expected && paint.waveColor === (ripple ? expected : null) &&
              Math.abs(paint.composite - 0.1) < 0.0001 && held === 0.1;
            const line = `${engine} ${mode} ${expanded ? "expanded" : "collapsed"} ${selected ? "selected" : "unselected"} ${ripple ? "ripple" : "no-ripple"}: ${pass ? "PASS" : "FAIL"} | active=${paint.active} selected=${paint.selected} | layer=${paint.layer} ${paint.layerColor}, wave=${paint.wave} ${paint.waveColor ?? "absent"} | effective=${paint.composite.toFixed(5)}, held=${held}, expected 0.10 ${expected}`;
            console.log(line);
            if (!pass) failures.push(line);
          }
        }
      }
    }
  } finally {
    await harness.close();
  }

  assert.equal(failures.length, 0, "Navigation rail pressed-layer failures");
  console.log(`Navigation rail pressed layers passed in ${engine}.`);
});
