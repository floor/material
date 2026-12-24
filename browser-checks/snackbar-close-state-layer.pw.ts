// Converted from scripts/check-snackbar-close-state-layer.ts
//
// The snackbar's default close button is a 48dp target around a 24dp glyph.
// Its hover layer and its pressed ripple are the 40dp round container of the
// small icon button (IconButtonSmallTokens), centred in that target, so they
// sit 4dp inside the 48dp snackbar on the top, bottom and end edges instead
// of filling the target and being cut flat by the container's edges. The
// focus ring is not clipped, and the compact close (a 40dp target) keeps its
// own layer. Read in Chromium and WebKit, light and dark, LTR and RTL.
import assert from "node:assert/strict";
import type { Browser } from "playwright";
import type { SnackbarComponent, SnackbarConfig } from "../src/components/snackbar/types";
import { settle } from "../scripts/browser-settle";
import type { Engine } from "../scripts/conformance/measure";
import { createSpecHarness } from "./harness";
import { engines, test } from "./fixtures";

type Fixture = {
  mtrl: { createSnackbar(config: SnackbarConfig): SnackbarComponent };
  measuredSnackbar?: SnackbarComponent;
};

type Box = { width: number; height: number; radius: string; top: number; right: number; bottom: number; left: number };

type Reading = {
  snackbar: [number, number];
  target: [number, number];
  glyph: [number, number];
  glyphOffset: [number, number];
  layer: Box;
  layerOpacity: number;
};

const close = ".mtrl-snackbar__close";

// The box of the close's state layer, its pressed clip or the close itself,
// as its distances from the snackbar's edges.
const readBox = (part: "layer" | "ripple" | "target") => {
  const snackbar = document.querySelector(".mtrl-snackbar")!.getBoundingClientRect();
  const button = document.querySelector<HTMLElement>(".mtrl-snackbar__close")!;
  const rect = button.getBoundingClientRect();
  let box = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
  let radius = getComputedStyle(button).borderTopLeftRadius;
  if (part === "layer") {
    const before = getComputedStyle(button, "::before");
    box = {
      left: rect.left + parseFloat(before.left),
      top: rect.top + parseFloat(before.top),
      width: parseFloat(before.width),
      height: parseFloat(before.height),
    };
    radius = before.borderTopLeftRadius;
  } else if (part === "ripple") {
    const ripple = button.querySelector<HTMLElement>(":scope > .mtrl-ripple")!;
    const clip = ripple.getBoundingClientRect();
    const style = getComputedStyle(ripple);
    box = { left: clip.left, top: clip.top, width: clip.width, height: clip.height };
    radius = style.borderTopLeftRadius;
    // A circle clip-path narrows the clip to a circle about its centre.
    const circle = /circle\(\s*([\d.]+)px(?:\s+at\s+50%\s+50%)?\s*\)/.exec(style.clipPath);
    if (circle) {
      const r = parseFloat(circle[1]!);
      box = { left: clip.left + clip.width / 2 - r, top: clip.top + clip.height / 2 - r, width: 2 * r, height: 2 * r };
      radius = `${r}px`;
    } else if (style.clipPath !== "none") {
      radius = `unread clip-path ${style.clipPath}`;
    }
  }
  const round = (value: number) => Math.round(value * 100) / 100;
  return {
    width: round(box.width),
    height: round(box.height),
    radius,
    top: round(box.top - snackbar.top),
    right: round(snackbar.right - (box.left + box.width)),
    bottom: round(snackbar.bottom - (box.top + box.height)),
    left: round(box.left - snackbar.left),
  };
};

engines("chromium", "webkit");

test("snackbar close state layer", async ({ launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const failures: string[] = [];
  const harness = await createSpecHarness({ component: "snackbar", engine }, await launchBrowser());
  const { page } = harness;
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const scheme of ["light", "dark"] as const) {
      for (const direction of ["ltr", "rtl"] as const) {
        for (const compactClose of [false, true]) {
          const name = `${engine} ${scheme} ${direction} ${compactClose ? "compact" : "default"}`;
          await page.mouse.move(0, 0);
          await page.evaluate(({ scheme, direction, compactClose }) => {
            const fixture = window as unknown as Fixture;
            fixture.measuredSnackbar?.destroy();
            (document.activeElement as HTMLElement | null)?.blur?.();
            document.documentElement.dir = direction;
            document.documentElement.setAttribute("data-theme-mode", scheme);
            fixture.measuredSnackbar = fixture.mtrl.createSnackbar({
              message: "Item stored successfully.",
              dismissible: true,
              duration: "indefinite",
              ...(compactClose ? { compactClose } : {}),
            });
            fixture.measuredSnackbar.show();
          }, { scheme, direction, compactClose });
          await settle(page, { target: ".mtrl-snackbar" });

          // Hover: the state layer
          await page.hover(close);
          const hovered = (await settle(page, {
            target: close,
            read: () => page.evaluate((readBoxSource) => {
              const readBox = new Function(`return (${readBoxSource})`)() as (part: string) => Box;
              const button = document.querySelector<HTMLElement>(".mtrl-snackbar__close")!;
              const snackbar = document.querySelector(".mtrl-snackbar")!.getBoundingClientRect();
              const target = button.getBoundingClientRect();
              const glyph = button.querySelector("svg")!.getBoundingClientRect();
              const round = (value: number) => Math.round(value * 100) / 100;
              return {
                snackbar: [round(snackbar.width), round(snackbar.height)],
                target: [round(target.width), round(target.height)],
                glyph: [round(glyph.width), round(glyph.height)],
                glyphOffset: [
                  round(glyph.left + glyph.width / 2 - (target.left + target.width / 2)),
                  round(glyph.top + glyph.height / 2 - (target.top + target.height / 2)),
                ],
                layer: readBox("layer"),
                layerOpacity: parseFloat(getComputedStyle(button, "::before").opacity),
              };
            }, readBox.toString()),
          })) as Reading;
          const targetBox = (await page.evaluate(
            (readBoxSource) => (new Function(`return (${readBoxSource})`)() as (part: string) => Box)("target"),
            readBox.toString(),
          )) as Box;

          // Press: the ripple's clip, held down until the shape settles
          const handle = (await page.locator(close).boundingBox())!;
          await page.mouse.move(handle.x + handle.width / 2, handle.y + handle.height / 2);
          await page.mouse.down();
          const pressed = (await settle(page, {
            target: close,
            read: () => page.evaluate(
              (readBoxSource) => (new Function(`return (${readBoxSource})`)() as (part: string) => Box)("ripple"),
              readBox.toString(),
            ),
          })) as Box;
          // Released away from the button, so the press is not a click that
          // dismisses the snackbar.
          await page.mouse.move(0, 0);
          await page.mouse.up();

          // Keyboard focus: the ring is drawn outside the target and nothing clips it
          // Reached with Tab: WebKit does not match :focus-visible after a
          // scripted focus().
          await page.evaluate(() => {
            (document.activeElement as HTMLElement | null)?.blur?.();
            document.querySelector<HTMLElement>("[data-tab-start]")?.remove();
            const start = document.createElement("button");
            start.setAttribute("data-tab-start", "");
            start.style.cssText = "position:fixed;top:0;left:0";
            document.body.prepend(start);
            start.focus();
          });
          for (let step = 0; step < 20; step++) {
            await page.keyboard.press("Tab");
            if (await page.evaluate(() => document.activeElement?.matches(".mtrl-snackbar__close") ?? false)) break;
          }
          const focus = (await settle(page, {
            target: close,
            read: () => page.evaluate(() => {
              const button = document.querySelector<HTMLElement>(".mtrl-snackbar__close")!;
              const style = getComputedStyle(button);
              const clippers: string[] = [];
              for (let node: HTMLElement | null = button; node; node = node.parentElement) {
                const own = getComputedStyle(node);
                if (own.clipPath !== "none") clippers.push(`${node.className} clip-path ${own.clipPath}`);
                if (node !== button && (own.overflowX !== "visible" || own.overflowY !== "visible") &&
                  node !== document.body && node !== document.documentElement) {
                  clippers.push(`${node.className} overflow ${own.overflowX}/${own.overflowY}`);
                }
              }
              return {
                focusVisible: button.matches(":focus-visible"),
                outline: `${style.outlineStyle} ${style.outlineWidth} offset ${style.outlineOffset}`,
                clippers,
              };
            }),
          }))!;

          console.log(`${name} ${JSON.stringify({ ...hovered, target: targetBox, pressed, focus })}`);

          const problems: string[] = [];
          const size = compactClose ? 40 : 48;
          if (hovered.target[0] !== size || hovered.target[1] !== size) {
            problems.push(`target ${hovered.target.join(" × ")}, wanted ${size} × ${size}`);
          }
          if (hovered.glyph[0] !== 24 || hovered.glyph[1] !== 24 || hovered.glyphOffset.some(offset => Math.abs(offset) > 0.5)) {
            problems.push(`glyph ${hovered.glyph.join(" × ")} off centre by ${hovered.glyphOffset.join(", ")}`);
          }
          if (!(hovered.layerOpacity > 0)) problems.push(`hover layer not shown (opacity ${hovered.layerOpacity})`);
          // The layer and the clip: 40 × 40, a full circle, centred in the target.
          const centred = (box: Box, what: string, radius: string) => {
            if (box.width !== 40 || box.height !== 40 || box.radius !== radius) {
              problems.push(`${what} ${box.width} × ${box.height} / ${box.radius}, wanted 40 × 40 / ${radius}`);
            }
            const dx = (box.left - box.right) - (targetBox.left - targetBox.right);
            const dy = (box.top - box.bottom) - (targetBox.top - targetBox.bottom);
            if (Math.abs(dx) > 1 || Math.abs(dy) > 1) problems.push(`${what} off the target's centre by ${dx / 2}, ${dy / 2}`);
          };
          centred(hovered.layer, "hover layer", "20px");
          if (compactClose) {
            // Unchanged: the 40dp container's own pressed shape clips the ripple.
            centred(pressed, "pressed ripple clip", "8px");
          } else {
            centred(pressed, "pressed ripple clip", "20px");
            const end = direction === "rtl" ? "left" : "right";
            for (const [what, box] of [["hover layer", hovered.layer], ["pressed ripple clip", pressed]] as const) {
              for (const edge of ["top", "bottom", end] as const) {
                if (box[edge] !== 4) problems.push(`${what} ${box[edge]}px from the snackbar's ${edge} edge, wanted 4px`);
              }
            }
          }
          if (!focus.focusVisible || !focus.outline.startsWith("solid 2px")) {
            problems.push(`focus ring ${focus.focusVisible ? focus.outline : "not shown"}`);
          }
          if (focus.clippers.length) problems.push(`focus ring clipped by ${focus.clippers.join("; ")}`);
          for (const problem of problems) failures.push(`${name}: ${problem}`);
        }
      }
    }
  } finally {
    await harness.close();
  }

  assert.equal(failures.length, 0, `\n${failures.join("\n")}`);
  console.log("Snackbar close state layer check passed.");
});
