/**
 * The M3 button-group overview figure: an XL group, narrow tonal icon
 * buttons on the ends, a filled wide label in the centre.
 *
 * m3.material.io/components/button-groups/specs and
 * m3.material.io/components/icon-buttons/specs, read 2026-11-26.
 * Icon button widths: narrow, default, wide. XL narrow is 104dp against a
 * 136dp height, so the ends are tall pills. The group squares only the
 * default width. A press still widens the pressed item and narrows its
 * neighbours from those measured widths (button groups, specs: a press
 * modifies the width of that button and the adjacent buttons).
 *
 * Neither the button nor the icon button has a colour-role option, so the
 * ends are the tonal style and the centre is filled. Those are the existing
 * variants, not a new colour API.
 */
import assert from "node:assert/strict";
import type { Page } from "playwright";

const ICON = '<svg viewBox="0 0 24 24"></svg>';

type Box = { bg: string; w: number; h: number; radius: number };

async function waitForPress(page: Page, groupId: string, pressedIndex: number): Promise<void> {
  await page.waitForFunction(({ groupId, pressedIndex }) => {
    const group = document.getElementById(groupId);
    const button = (group?.shadowRoot ?? group)?.querySelectorAll("button")[pressedIndex];
    return button?.getAnimations().some(animation => {
      const effect = animation.effect as KeyframeEffect | null;
      return effect?.getKeyframes().some(frame => "width" in frame) && effect.getComputedTiming().progress === 1;
    });
  }, { groupId, pressedIndex }, { timeout: 2000 });
}

async function waitForRelease(page: Page, groupId: string): Promise<void> {
  await page.waitForFunction(groupId => {
    const group = document.getElementById(groupId);
    const pressing = "mtrl-button-group--pressing";
    return !group?.classList.contains(pressing) && !group?.shadowRoot?.querySelector(`.${pressing}`);
  }, groupId, { timeout: 2000 });
}

export async function checkButtonGroupFigure(page: Page, check: (name: string) => void): Promise<void> {
  check("button group: the XL figure mixes variant and width");

  await page.evaluate((icon) => {
    const host = document.getElementById("host") as HTMLElement;
    host.innerHTML = "";
    const w = window as unknown as {
      mtrl: { createButtonGroup: (c: object) => { element: HTMLElement } };
    };
    const group = w.mtrl.createButtonGroup({
      size: "xl",
      variant: "tonal",
      buttons: [
        { icon, ariaLabel: "Accessibility", variant: "tonal", width: "narrow" },
        { text: "Get started", variant: "filled" },
        { icon, ariaLabel: "Language", variant: "tonal", width: "narrow" },
      ],
    });
    group.element.id = "figure";
    host.append(group.element);
  }, ICON);

  const boxes = (): Promise<Box[]> => page.evaluate(() => {
    const group = document.getElementById("figure")!;
    return [...group.children].map((node) => {
      const el = node as HTMLElement;
      const style = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return {
        bg: style.backgroundColor,
        w: rect.width,
        h: rect.height,
        radius: parseFloat(style.borderTopLeftRadius),
      };
    });
  });

  const resting = await boxes();
  assert.equal(resting.length, 3);
  // The ends share a background and the centre does not. Each end is
  // narrower than it is tall.
  assert.equal(resting[0].bg, resting[2].bg);
  assert.notEqual(resting[1].bg, resting[0].bg);
  assert.ok(resting[0].w < resting[0].h, `left ${resting[0].w}x${resting[0].h}`);
  assert.ok(resting[2].w < resting[2].h, `right ${resting[2].w}x${resting[2].h}`);
  assert.ok(resting[1].w > resting[1].h, `centre ${resting[1].w}x${resting[1].h}`);
  // A pill: the corner is at least half the shorter side, so the ends are
  // not square-cornered blocks. A circle would have failed the width check.
  assert.ok(resting[0].radius >= resting[0].w / 2 - 1);
  assert.ok(resting[2].radius >= resting[2].w / 2 - 1);

  const centre = page.locator("#figure > :nth-child(2)");
  const at = await centre.boundingBox();
  assert.ok(at);
  await page.mouse.move(at.x + at.width / 2, at.y + at.height / 2);
  await page.mouse.down();
  try {
    await waitForPress(page, "figure", 1);
    const pressed = await boxes();
    assert.ok(pressed[1].w > resting[1].w + 1, `centre grew ${resting[1].w} -> ${pressed[1].w}`);
    assert.ok(pressed[0].w < resting[0].w - 1, `left narrowed ${resting[0].w} -> ${pressed[0].w}`);
    assert.ok(pressed[2].w < resting[2].w - 1, `right narrowed ${resting[2].w} -> ${pressed[2].w}`);
  } finally {
    await page.mouse.up();
  }
  await waitForRelease(page, "figure");
  const released = await boxes();
  assert.ok(Math.abs(released[0].w - resting[0].w) < 1);
  assert.ok(Math.abs(released[1].w - resting[1].w) < 1);
  assert.ok(Math.abs(released[2].w - resting[2].w) < 1);
}

/** A narrow icon still transfers width whether its rest comes from an item or a CSS part. */
export async function checkNarrowButtonGroupPress(page: Page, check: (name: string) => void): Promise<void> {
  for (const widthSource of ["item", "part"] as const) {
    for (const zoom of [1, 0.84109]) {
      for (const pressedIndex of [0, 1]) {
        const name = `button group narrow ${widthSource} at ${zoom}×, pressing ${pressedIndex === 0 ? "icon" : "label"}`;
        check(name);
        await page.evaluate(({ widthSource, zoom, icon }) => {
          const host = document.getElementById("host")!;
          const wrapper = document.createElement("div");
          wrapper.style.zoom = String(zoom);
          wrapper.innerHTML = `
            <style>#narrow-part::part(icon-button) { width: 104px; }</style>
            <m-button-group id="narrow-${widthSource}" kind="standard" size="xl" variant="tonal">
              <m-button-group-item aria-label="Accessibility"></m-button-group-item>
              <m-button-group-item variant="filled">Get started</m-button-group-item>
              <m-button-group-item aria-label="Language"></m-button-group-item>
            </m-button-group>`;
          const items = wrapper.querySelectorAll("m-button-group-item[aria-label]");
          for (const item of items) {
            item.setAttribute("icon", icon);
            if (widthSource === "item") item.setAttribute("width", "narrow");
          }
          host.replaceChildren(wrapper);
        }, { widthSource, zoom, icon: ICON });

        const surface = page.locator(`#narrow-${widthSource} .mtrl-button-group`);
        const buttons = surface.locator("button");
        await buttons.nth(2).waitFor();
        await page.evaluate(() => document.fonts.ready);
        const widths = () => buttons.evaluateAll(elements => elements.map(element => element.getBoundingClientRect().width));
        const rest = await widths();
        const target = await buttons.nth(pressedIndex).boundingBox();
        assert.ok(target, name);
        const effectiveZoom = target.height / 136;
        assert.ok(Math.abs(effectiveZoom - zoom) < 0.01, `${name}: XL height is ${target.height}`);
        for (const i of [0, 2]) {
          assert.ok(Math.abs(rest[i] / effectiveZoom - 104) < 0.15, `${name}: resting icon width ${rest[i] / effectiveZoom}`);
        }
        await page.mouse.move(target.x + target.width / 2, target.y + target.height / 2);
        await page.mouse.down();
        const groupId = `narrow-${widthSource}`;
        const changesWidth = widthSource === "item" && zoom === 1 && pressedIndex === 0;
        try {
          await waitForPress(page, groupId, pressedIndex);
          const held = await widths();
          const total = (values: number[]) => values.reduce((sum, width) => sum + width, 0);
          assert.ok(held[pressedIndex] > rest[pressedIndex] + 1, `${name}: the held button does not grow`);
          if (pressedIndex === 1) {
            for (const i of [0, 2]) assert.ok(held[i] < rest[i] - 1, `${name}: icon ${i} does not give width`);
          } else {
            assert.ok(held[1] < rest[1] - 1, `${name}: the label button does not give width`);
          }
          assert.ok(Math.abs(total(held) - total(rest)) < 0.15, `${name}: total button width drifts`);
          if (changesWidth) {
            check("button group: changing an item's width cancels a held press");
            await page.locator("#narrow-item m-button-group-item").first().evaluate(item => item.setAttribute("width", "wide"));
            await waitForRelease(page, groupId);
            rest[0] = 184;
            // Wait for CSS layout to settle while the pointer is still held.
            await page.waitForFunction(({ groupId, rest }) => {
              const buttons = document.getElementById(groupId)?.shadowRoot?.querySelectorAll("button");
              return buttons?.length === rest.length && [...buttons].every((button, i) =>
                Math.abs(button.getBoundingClientRect().width - rest[i]) < 0.15);
            }, { groupId, rest }, { timeout: 2000 });
          }
        } finally {
          await page.mouse.up();
        }
        await waitForRelease(page, groupId);
        const released = await widths();
        assert.equal(released.length, rest.length, name);
        assert.ok(released.every((width, i) => Math.abs(width - rest[i]) < 0.15), `${name}: released widths ${released.join(", ")} vs ${rest.join(", ")}`);
      }
    }
  }
}
