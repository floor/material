/** A held press in a standard group never clips a neighbour's label (floor/material#552). */
import assert from "node:assert/strict";
import type { Page } from "playwright";

/** What layout sees on one neighbour of a pressed button. */
type NeighbourSample = {
  width: number;
  padStart: number;
  padEnd: number;
  labelClient: number;
  labelScroll: number;
};

/** One measurement of the whole group while a button is held or released. */
type PressSample = {
  pressedWidth: number;
  neighbours: NeighbourSample[];
  groupWidth: number;
};

/**
 * Wait until the group and all of its buttons keep the same bounding-box widths
 * (within 0.01 px) across `stableFrames` consecutive animation frames, or until
 * `timeoutMs` elapses. Runs in-page so rAF-driven press springs settle cleanly
 * even under CPU throttling.
 *
 * When `departFrom` is supplied (the held phase), stable frames are counted
 * only after the pressed button's width has left its resting width (> 0.1 px),
 * so a spring that starts a frame or two after `mouse.down()` cannot resolve
 * on resting widths.
 */
async function waitForSettledWidths(
  page: Page,
  opts: {
    sceneId?: string;
    groupId: string;
    inElementShadow?: boolean;
    departFrom?: { widthIndex: number; restWidth: number };
    timeoutMs?: number;
    stableFrames?: number;
  },
): Promise<{ settled: boolean; moved: boolean; elapsedMs: number }> {
  const { sceneId, groupId, inElementShadow = false, departFrom, timeoutMs = 2500, stableFrames = 4 } = opts;
  return page.evaluate(
    ({ sceneId, groupId, inElementShadow, departFrom, timeoutMs, stableFrames }) =>
      new Promise<{ settled: boolean; moved: boolean; elapsedMs: number }>((resolve) => {
        const readWidths = (): number[] => {
          const root: ParentNode = sceneId
            ? (inElementShadow
                ? document.getElementById(sceneId)!.querySelector("m-button-group")!.shadowRoot!
                : document.getElementById(sceneId)!)
            : document;
          const group = root.querySelector(`#${groupId}`) as HTMLElement | null;
          if (!group) return [];
          const buttons = [...group.querySelectorAll("button")];
          return [group.getBoundingClientRect().width, ...buttons.map((b) => b.getBoundingClientRect().width)];
        };
        const start = performance.now();
        let prev = readWidths();
        let moved = !departFrom || (
          prev.length > departFrom.widthIndex &&
          Math.abs(prev[departFrom.widthIndex]! - departFrom.restWidth) > 0.1
        );
        let stable = 0;
        const step = () => {
          const now = performance.now();
          const cur = readWidths();
          if (
            !moved &&
            departFrom &&
            cur.length > departFrom.widthIndex &&
            Math.abs(cur[departFrom.widthIndex]! - departFrom.restWidth) > 0.1
          ) {
            moved = true;
          }
          const same =
            cur.length > 0 &&
            cur.length === prev.length &&
            cur.every((w, i) => Math.abs(w - prev[i]!) <= 0.01);
          stable = moved && same ? stable + 1 : 0;
          prev = cur;
          if (moved && stable >= stableFrames) {
            resolve({ settled: true, moved: true, elapsedMs: Math.round(now - start) });
            return;
          }
          if (now - start >= timeoutMs) {
            resolve({ settled: false, moved, elapsedMs: Math.round(now - start) });
            return;
          }
          requestAnimationFrame(step);
        };
        requestAnimationFrame(step);
      }),
    { sceneId, groupId, inElementShadow, departFrom, timeoutMs, stableFrames },
  );
}

/**
 * The press interaction of a standard button group, in a real browser.
 *
 * m3.material.io (button groups, specs) sets the pressed width multiplier
 * (15% at every size) and says a press "modify[s] the width and shape of
 * that button and adjacent buttons"; how much a neighbour may lose is this
 * library's own contract — "limited to the neighbour's padding on the facing
 * side so its label never clips" (button-group.ts). JSDOM has no layout, so
 * the unit press tests cannot see a clipped label; this check can.
 *
 * A real pointer is held down (no pointerup) on the end and the middle button
 * of groups at m, s and xs, in LTR and RTL. While held, each neighbour's
 * label must keep its whole text — `scrollWidth` within `clientWidth` — both
 * mid-ease (80 ms) and settled (the :active spatial spring is 450 ms), and
 * the neighbour must actually narrow and the pressed button widen, so a
 * press interaction that silently stopped cannot pass. Release must restore
 * the stylesheet's width and paddings.
 */
export async function checkButtonGroupPress(page: Page, check: (name: string) => void): Promise<void> {
  // Long labels, so an intrinsic text width beyond any container here makes
  // scrollWidth a real measure of a clipped label. The middle-press cases use
  // a shorter pressed label: three m buttons with the longer one overflow the
  // 900px viewport the page runs at.
  const NEIGHBOUR_LABEL = "Categorisation and filters for this list";
  const END_PRESSED_LABEL = "Show related products and collections";
  const MIDDLE_PRESSED_LABEL = "Show related products";

  await page.evaluate(() => {
    const host = document.getElementById("host") as HTMLElement;
    host.innerHTML = "";
  });

  const mount = async (id: string, size: string, dir: string, pressed: "end" | "middle") => {
    const pressedLabel = pressed === "end" ? END_PRESSED_LABEL : MIDDLE_PRESSED_LABEL;
    const labels = pressed === "end" ? [NEIGHBOUR_LABEL, pressedLabel] : [NEIGHBOUR_LABEL, pressedLabel, NEIGHBOUR_LABEL];
    await page.evaluate(
      ({ caseId, sizeName, direction, texts }) => {
        const w = window as unknown as {
          mtrl: { createButtonGroup: (c: object) => { element: HTMLElement } };
        };
        const host = document.getElementById("host") as HTMLElement;
        host.innerHTML = "";
        const holder = document.createElement("div");
        holder.id = caseId;
        holder.setAttribute("dir", direction);
        const group = w.mtrl.createButtonGroup({
          kind: "standard",
          size: sizeName,
          buttons: texts.map((text: string) => ({ text })),
        });
        group.element.id = `${caseId}-group`;
        holder.append(group.element);
        host.append(holder);
      },
      { caseId: id, sizeName: size, direction: dir, texts: labels }
    );
  };

  const sample = (id: string, pressedIndex: number): Promise<PressSample> =>
    page.evaluate(
      ({ caseId, pressed }) => {
        const group = document.getElementById(`${caseId}-group`)!;
        const buttons = [...group.querySelectorAll("button")] as HTMLElement[];
        // The label span: the leaf child carrying the button's whole text.
        const labelOf = (button: HTMLElement): HTMLElement =>
          ([...button.querySelectorAll("*")] as HTMLElement[]).find(
            (child) => child.childElementCount === 0 && child.textContent?.trim() === button.textContent?.trim()
          ) as HTMLElement;
        const neighbourOf = (button: HTMLElement) => {
          const style = getComputedStyle(button);
          const label = labelOf(button);
          return {
            width: button.getBoundingClientRect().width,
            padStart: parseFloat(style.paddingLeft),
            padEnd: parseFloat(style.paddingRight),
            labelClient: label ? label.clientWidth : -1,
            labelScroll: label ? label.scrollWidth : -1,
          };
        };
        return {
          pressedWidth: buttons[pressed].getBoundingClientRect().width,
          neighbours: buttons.filter((_, i) => i !== pressed).map(neighbourOf),
          groupWidth: group.getBoundingClientRect().width,
        };
      },
      { caseId: id, pressed: pressedIndex }
    );

  for (const size of ["m", "s", "xs"] as const) {
    for (const dir of ["ltr", "rtl"] as const) {
      for (const pressed of ["end", "middle"] as const) {
        const id = `bg-press-${size}-${dir}-${pressed}`;
        // Index 1 is the end button of two, and the middle button of three.
        const pressedIndex = 1;
        await mount(id, size, dir, pressed);
        const before = await sample(id, pressedIndex);
        const target = page.locator(`#${id}-group button`).nth(pressedIndex);
        const box = await target.boundingBox();
        assert.ok(box, `no box for ${id}`);
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        // The :active spatial spring is 450ms: 80ms is mid-ease, then wait
        // until the rAF spring settles before sampling the held target.
        await page.waitForTimeout(80); // stays: a sample mid-press, by design
        const mid = await sample(id, pressedIndex);
        const heldSettle = await waitForSettledWidths(page, {
          groupId: `${id}-group`,
          departFrom: { widthIndex: pressedIndex + 1, restWidth: before.pressedWidth },
        });
        assert.ok(
          heldSettle.settled,
          `${size} ${dir}, ${pressed} button pressed: held widths did not settle within ${heldSettle.elapsedMs} ms (moved=${heldSettle.moved})`,
        );
        const settled = await sample(id, pressedIndex);
        await page.mouse.up();
        const releaseSettle = await waitForSettledWidths(page, { groupId: `${id}-group` });
        assert.ok(
          releaseSettle.settled,
          `${size} ${dir}, ${pressed} button pressed: released widths did not settle within ${releaseSettle.elapsedMs} ms`,
        );
        const released = await sample(id, pressedIndex);

        const where = `${size} ${dir}, ${pressed} button pressed`;
        for (const at of [
          { name: "mid-ease", data: mid },
          { name: "settled", data: settled },
        ]) {
          for (const [i, n] of at.data.neighbours.entries()) {
            assert.ok(
              n.labelScroll <= n.labelClient + 0.5,
              `${where}: neighbour ${i} clips its label ${at.name} — scrollWidth ${n.labelScroll} > clientWidth ${n.labelClient}`
            );
          }
        }
        for (const [i, n] of settled.neighbours.entries()) {
          assert.ok(
            n.width < before.neighbours[i].width - 1,
            `${where}: neighbour ${i} does not narrow while pressed (${before.neighbours[i].width} → ${n.width})`
          );
        }
        assert.ok(
          settled.pressedWidth > before.pressedWidth + 1,
          `${where}: the pressed button does not widen (${before.pressedWidth} → ${settled.pressedWidth})`
        );
        assert.ok(
          Math.abs(settled.groupWidth - before.groupWidth) < 0.5,
          `${where}: the group width changes while pressed (${before.groupWidth} → ${settled.groupWidth})`
        );
        for (const [i, n] of released.neighbours.entries()) {
          assert.ok(
            Math.abs(n.width - before.neighbours[i].width) < 0.5,
            `${where}: neighbour ${i} keeps width ${n.width} after release, was ${before.neighbours[i].width}`
          );
          assert.ok(
            Math.abs(n.padStart - before.neighbours[i].padStart) < 0.5 &&
              Math.abs(n.padEnd - before.neighbours[i].padEnd) < 0.5,
            `${where}: neighbour ${i} keeps padding ${n.padStart}/${n.padEnd} after release, was ${before.neighbours[i].padStart}/${before.neighbours[i].padEnd}`
          );
        }
        check(`button group press: the held ${where} keeps every neighbour's label whole and restores on release`);
      }
    }
  }
  await checkButtonGroupPressZoom(page, check);
}

export async function checkButtonGroupPressZoom(page: Page, check: (name: string) => void): Promise<void> {
  const zooms = [1, 0.84109, 0.65, 0.8, 1.25, 2];
  const failures: string[] = [];

  for (const form of ["element", "factory"] as const) {
    for (const direction of ["ltr", "rtl"] as const) {
      for (const sizing of ["fixed", "natural"] as const) {
        for (const pressed of [1, 2]) {
          const where = `${form} ${direction} ${sizing} ${pressed === 1 ? "middle" : "end"}`;
          const samples = [];
          for (const zoom of zooms) {
            const point = await page.evaluate(({ form, direction, sizing, pressed, zoom }) => {
              const { mtrl } = window as unknown as {
                mtrl: { createButtonGroup: (config: object) => { element: HTMLElement } };
              };
              const host = document.getElementById("host")!;
              const scene = document.createElement("div");
              scene.id = "bg-press-zoom";
              scene.dir = direction;
              scene.style.cssText = `width: 420px; zoom: ${zoom}`;
              const style = document.createElement("style");
              style.textContent = `
                #bg-press-zoom m-button-group { --mtrl-button-group-gap: 8px; }
                #bg-press-zoom m-button-group::part(button),
                #bg-press-zoom .mtrl-button-group > .mtrl-button { font-size: 24px; }
                ${sizing === "fixed" ? `
                  #bg-press-zoom m-button-group::part(button),
                  #bg-press-zoom .mtrl-button-group > .mtrl-button { width: 220px; }
                  #bg-press-zoom m-button-group::part(icon-button),
                  #bg-press-zoom .mtrl-button-group > .mtrl-icon-button { width: 64px; min-width: 64px; }
                ` : ""}
              `;
              const icon = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="currentColor"/></svg>';
              const items = [{ ariaLabel: "Accessibility", icon }, { text: "Get started" }, { ariaLabel: "Language", icon }];
              let group: HTMLElement;
              if (form === "element") {
                const element = document.createElement("m-button-group");
                element.setAttribute("size", "l");
                element.setAttribute("variant", "tonal");
                for (const { ariaLabel, icon, text } of items) {
                  const item = document.createElement("m-button-group-item");
                  if (ariaLabel && icon) {
                    item.setAttribute("aria-label", ariaLabel);
                    item.setAttribute("icon", icon);
                  }
                  item.textContent = text ?? "";
                  element.append(item);
                }
                scene.append(style, element);
                host.replaceChildren(scene);
                group = element.shadowRoot!.querySelector<HTMLElement>(".mtrl-button-group")!;
              } else {
                group = mtrl.createButtonGroup({ kind: "standard", size: "l", variant: "tonal", buttons: items }).element;
                scene.append(style, group);
                host.replaceChildren(scene);
              }
              group.id = "bg-press-zoom-group";
              const buttons = [...group.querySelectorAll("button")];
              // Compare settled targets independently of refresh rate. The
              // cases above exercise the press and release transitions.
              for (const button of buttons) button.style.transitionProperty = "none";
              buttons[pressed].focus({ preventScroll: true });
              const box = buttons[pressed].getBoundingClientRect();
              return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
            }, { form, direction, sizing, pressed, zoom });

            const measure = () => page.evaluate(({ form, pressed }) => {
              const scene = document.getElementById("bg-press-zoom")!;
              const root = form === "element" ? scene.querySelector("m-button-group")!.shadowRoot! : scene;
              const group = root.querySelector("#bg-press-zoom-group")!;
              const buttons = [...group.querySelectorAll("button")];
              const label = group.querySelector(".mtrl-button__text")!;
              return {
                widths: [group.getBoundingClientRect().width, ...buttons.map(button => button.getBoundingClientRect().width)],
                labelOverflow: label.scrollWidth - label.clientWidth,
                active: buttons[pressed].matches(":active"),
              };
            }, { form, pressed });

            const rest = await measure();
            await page.mouse.move(point.x, point.y);
            await page.mouse.down();
            let held;
            let heldSettled = true;
            let heldElapsedMs = 0;
            try {
              const settle = await waitForSettledWidths(page, {
                sceneId: "bg-press-zoom",
                groupId: "bg-press-zoom-group",
                inElementShadow: form === "element",
                departFrom: { widthIndex: pressed + 1, restWidth: rest.widths[pressed + 1]! },
              });
              heldSettled = settle.settled;
              heldElapsedMs = settle.elapsedMs;
              held = await measure();
            } finally {
              await page.mouse.up();
            }
            if (!heldSettled) {
              failures.push(`${where} at ${zoom}×: held widths did not settle within ${heldElapsedMs} ms`);
            }
            samples.push({ zoom, rest, held });
          }

          const before = failures.length;
          const reference = samples[0];
          const noShrink = (width: number, rest: number) => width >= rest - 0.5;
          for (const { zoom, rest, held } of samples) {
            const at = `${where} at ${zoom}×`;
            if (!held.active) failures.push(`${at}: pointer missed the button`);
            for (const phase of ["rest", "held"] as const) {
              const actual = phase === "rest" ? rest : held;
              for (const [index, width] of actual.widths.entries()) {
                const expected = reference[phase].widths[index] * zoom;
                if (Math.abs(width - expected) > 0.5) {
                  failures.push(`${at}: ${phase} ${["group", "first", "middle", "last"][index]} width ${width.toFixed(2)} px, expected ${expected.toFixed(2)} px`);
                }
              }
            }
            if (!noShrink(held.widths[0], rest.widths[0]) || !noShrink(held.widths[pressed + 1], rest.widths[pressed + 1])) {
              failures.push(`${at}: a press shrank the group or the pressed button`);
            }
            if (!(held.widths[pressed + 1]! > rest.widths[pressed + 1]! + 0.5)) {
              failures.push(`${at}: pressed button did not widen beyond 0.5 px (${rest.widths[pressed + 1]!.toFixed(2)} px → ${held.widths[pressed + 1]!.toFixed(2)} px)`);
            }
            // WebKit can round text and its box one pixel apart at rest.
            if (held.labelOverflow > Math.min(1, Math.max(0, rest.labelOverflow))) {
              failures.push(`${at}: the label overflows by ${held.labelOverflow} px (resting ${rest.labelOverflow} px)`);
            }
          }
          if (failures.length === before) check(`button group press zoom: ${where} matches the unzoomed geometry at all six scales`);
        }
      }
    }
  }

  await page.locator("#bg-press-zoom").evaluate(scene => scene.remove());
  assert.equal(failures.length, 0, `Button group CSS zoom: ${failures.length} measurements failed\n${failures.join("\n")}`);
}
