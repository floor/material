/**
 * Drift check for #875 ("Dialog: the default 'scale' animation expands down; .mtrl-dialog--scale is never applied").
 *
 * Verifies in Chromium and WebKit:
 *   1. Default `createDialog()` (and explicit `animation: 'scale'`) applies `.mtrl-dialog--scale`,
 *      uses centered `transform-origin`, starts at uniform `scale(0.8)` (`matrix(0.8, 0, 0, 0.8, 0, 0)`),
 *      and settles to identity (`matrix(1, 0, 0, 1, 0, 0)`) with `opacity: 1` after open().
 *   2. Under `prefers-reduced-motion: reduce`, closed transform is `none` and transition is opacity-only.
 *   3. `slide-up`, `slide-down`, and `fade` still apply their own modifier classes.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type Page } from "playwright";
import * as sass from "sass";
import { launchChromium } from "./browser-profile";
import { settle } from "./browser-settle";
import { baseStyles, componentStyles } from "./style-manifest";
import type createDialog from "../src/components/dialog";

type DialogWindow = Window & {
  core: { createDialog: typeof createDialog };
  dialog?: ReturnType<typeof createDialog>;
};

const built = await Bun.build({
  entrypoints: [resolve("src/components/dialog/index.ts")],
  target: "browser",
});
assert(built.success, String(built.logs));
const entryDataUrl = `data:text/javascript;base64,${Buffer.from(await built.outputs[0]!.text()).toString("base64")}`;

const css = sass.compileString(
  [...baseStyles, componentStyles.dialog.source].map((s) => `@use "${s}";`).join("\n"),
  { loadPaths: [resolve("src/styles")], logger: sass.Logger.silent },
).css;

const near = (a: number, b: number, tol = 0.5) => Math.abs(a - b) <= tol;

const runOnPage = async (page: Page, engine: string, reducedMotion: "no-preference" | "reduce") => {
  await page.emulateMedia({ reducedMotion });
  await page.setViewportSize({ width: 800, height: 600 });
  await page.setContent(
    '<!doctype html><html data-theme="baseline" data-theme-mode="light"><head></head><body></body></html>',
  );
  await page.addStyleTag({ content: css });
  await page.evaluate(async (entry) => {
    (window as unknown as DialogWindow).core = { createDialog: (await import(entry)).default };
  }, entryDataUrl);

  const failures: string[] = [];
  const check = (name: string, ok: boolean, detail: string) => {
    if (!ok) failures.push(`${engine}/${reducedMotion} ${name}: ${detail}`);
  };

  // Mount closed default dialog (append overlay to body so computed styles resolve)
  const closed = await page.evaluate(() => {
    const w = window as unknown as DialogWindow;
    w.dialog?.destroy();
    w.dialog = w.core.createDialog({ title: "Confirm", content: "Proceed with update?" });
    document.body.append(w.dialog.overlay);
    const el = w.dialog.element;
    const cs = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const [ox, oy] = cs.transformOrigin.split(" ").map(Number.parseFloat);
    return {
      hasScaleClass: el.classList.contains("mtrl-dialog--scale"),
      transform: cs.transform,
      transitionProperty: cs.transitionProperty,
      ox: ox ?? 0,
      oy: oy ?? 0,
      w: rect.width,
      h: rect.height,
    };
  });

  check("has-scale-class", closed.hasScaleClass, `missing .mtrl-dialog--scale`);
  if (reducedMotion === "no-preference") {
    check("closed-transform", closed.transform === "matrix(0.8, 0, 0, 0.8, 0, 0)", `got ${closed.transform}`);
    check(
      "transform-origin-center",
      near(closed.ox, closed.w / 2 / 0.8, 2) && near(closed.oy, closed.h / 2 / 0.8, 2),
      `origin (${closed.ox}, ${closed.oy}) vs box (${closed.w}x${closed.h})`,
    );
  } else {
    check("reduced-closed-transform", closed.transform === "none", `got ${closed.transform}`);
    check("reduced-transition", !closed.transitionProperty.includes("transform"), `got ${closed.transitionProperty}`);
  }

  // Open and wait for transition to settle completely (no mid-transition reads)
  await page.evaluate(() => {
    const w = window as unknown as DialogWindow;
    w.dialog!.open();
  });
  await page.locator(".mtrl-dialog--visible").waitFor({ state: "attached" });
  await settle(page, { target: ".mtrl-dialog" });

  const open = await page.evaluate(() => {
    const el = (window as unknown as DialogWindow).dialog!.element;
    const cs = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    return {
      transform: cs.transform,
      opacity: cs.opacity,
      w: rect.width,
      h: rect.height,
    };
  });

  check(
    "settled-open-transform",
    open.transform === "matrix(1, 0, 0, 1, 0, 0)" || open.transform === "none",
    `got ${open.transform}`,
  );
  check("settled-open-opacity", open.opacity === "1", `got ${open.opacity}`);
  check("settled-open-size", open.w >= 280 && open.w <= 560 && open.h > 0, `got ${open.w}x${open.h}`);

  // Check explicit non-default animation classes still attach
  if (reducedMotion === "no-preference") {
    const others = await page.evaluate(() => {
      const w = window as unknown as DialogWindow;
      w.dialog?.destroy();
      const out: Record<string, boolean> = {};
      for (const anim of ["slide-up", "slide-down", "fade"] as const) {
        const d = w.core.createDialog({ title: "T", animation: anim });
        out[anim] = d.element.classList.contains(`mtrl-dialog--${anim}`);
        d.destroy();
      }
      return out;
    });
    for (const [anim, ok] of Object.entries(others)) {
      check(`class-${anim}`, ok, `missing .mtrl-dialog--${anim}`);
    }
  }

  return failures;
};

const allFailures: string[] = [];
for (const engine of ["chromium", "webkit"] as const) {
  const handle =
    engine === "chromium"
      ? await launchChromium({ headless: true })
      : await webkit.launch({ headless: true });
  try {
    for (const rm of ["no-preference", "reduce"] as const) {
      const page =
        engine === "chromium"
          ? await (handle as Awaited<ReturnType<typeof launchChromium>>).newPage()
          : await (handle as Awaited<ReturnType<typeof webkit.launch>>).newPage();
      try {
        allFailures.push(...(await runOnPage(page, engine, rm)));
      } finally {
        await page.close();
      }
    }
  } finally {
    await handle.close();
  }
}

if (allFailures.length > 0) {
  console.error(`DIALOG #875 CHECK FAILED (${allFailures.length} failures):`);
  for (const f of allFailures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log("DIALOG #875 CHECK PASSED (chromium + webkit, normal + reduced-motion)");
