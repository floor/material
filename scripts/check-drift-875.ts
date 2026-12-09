/**
 * Drift check for #875 ("Dialog: explicit animation: 'scale' applies .mtrl-dialog--scale").
 *
 * Verifies in Chromium and WebKit (normal + prefers-reduced-motion: reduce,
 * settling transitions before every post-open read):
 *   1. Default `createDialog()` (no `animation`): keeps today's M3 enter/exit
 *      vertical expand (`matrix(1, 0, 0, 0.35, 0, -50)` from top center, no
 *      `.mtrl-dialog--scale`), settles to identity with `opacity: 1`.
 *   2. Explicit `animation: 'scale'` on a basic dialog: applies `.mtrl-dialog--scale`,
 *      centered `transform-origin`, closed `matrix(0.8, 0, 0, 0.8, 0, 0)`, settles
 *      to identity with `opacity: 1`.
 *   3. Full-screen dialog with explicit `animation: 'scale'`: does NOT apply
 *      `.mtrl-dialog--scale` (keeps `.mtrl-dialog--fullscreen` bottom slide-up).
 *   4. Reduced motion (`prefers-reduced-motion: reduce`): closed transform is
 *      `none` and `transitionProperty` excludes `transform` for both default
 *      and explicit `animation: 'scale'`.
 *   5. `slide-up`, `slide-down`, and `fade` still attach their modifier classes.
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type Page } from "playwright";
import * as sass from "sass";
import { launchChromium } from "./browser-profile";
import { settle } from "./browser-settle";
import { baseStyles, componentStyles } from "./style-manifest";
import type createDialog from "../src/components/dialog";
import type { DialogConfig } from "../src/components/dialog/types";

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

const near = (a: number, b: number, tol = 2) => Math.abs(a - b) <= tol;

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

  const inspectCase = async (cfg: DialogConfig) => {
    // Pass a plain object: Playwright's evaluate generics instantiate the
    // config's handler types too deeply for the scripts tsconfig (TS2589).
    const plain = JSON.parse(JSON.stringify(cfg)) as Record<string, unknown>;
    const closed = await page.evaluate((config) => {
      const w = window as unknown as DialogWindow;
      w.dialog?.destroy();
      w.dialog = w.core.createDialog(config);
      document.body.append(w.dialog.overlay);
      const el = w.dialog.element;
      const cs = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      const [ox, oy] = cs.transformOrigin.split(" ").map(Number.parseFloat);
      return {
        hasScaleClass: el.classList.contains("mtrl-dialog--scale"),
        hasFullscreenClass: el.classList.contains("mtrl-dialog--fullscreen"),
        transform: cs.transform,
        transitionProperty: cs.transitionProperty,
        ox: ox ?? 0,
        oy: oy ?? 0,
        w: rect.width,
        h: rect.height,
      };
    }, plain);

    await page.evaluate(() => {
      (window as unknown as DialogWindow).dialog!.open();
    });
    await page.locator(".mtrl-dialog--visible").waitFor({ state: "attached" });
    await settle(page, { target: ".mtrl-dialog" });

    const open = await page.evaluate(() => {
      const el = (window as unknown as DialogWindow).dialog!.element;
      const cs = getComputedStyle(el);
      const rect = el.getBoundingClientRect();
      return { transform: cs.transform, opacity: cs.opacity, w: rect.width, h: rect.height };
    });
    return { closed, open };
  };

  // 1. Default dialog (no animation passed): keeps M3 vertical expand, no .mtrl-dialog--scale
  const def = await inspectCase({ title: "Confirm", content: "Proceed with update?" });
  check("default/no-scale-class", !def.closed.hasScaleClass, "unexpected .mtrl-dialog--scale on default dialog");
  if (reducedMotion === "no-preference") {
    check("default/closed-transform", def.closed.transform === "matrix(1, 0, 0, 0.35, 0, -50)", `got ${def.closed.transform}`);
    check("default/origin-top", near(def.closed.oy, 0), `origin y=${def.closed.oy}`);
  } else {
    check("default/reduced-transform", def.closed.transform === "none", `got ${def.closed.transform}`);
    check("default/reduced-transition", !def.closed.transitionProperty.includes("transform"), `got ${def.closed.transitionProperty}`);
  }
  check("default/settled-open", (def.open.transform === "matrix(1, 0, 0, 1, 0, 0)" || def.open.transform === "none") && def.open.opacity === "1", `got ${JSON.stringify(def.open)}`);

  // 2. Explicit animation: 'scale' on basic dialog: applies .mtrl-dialog--scale, centered 0.8 scale
  const sc = await inspectCase({ title: "Confirm", content: "Proceed with update?", animation: "scale" });
  check("scale/has-scale-class", sc.closed.hasScaleClass, "missing .mtrl-dialog--scale for explicit animation: 'scale'");
  if (reducedMotion === "no-preference") {
    check("scale/closed-transform", sc.closed.transform === "matrix(0.8, 0, 0, 0.8, 0, 0)", `got ${sc.closed.transform}`);
    check(
      "scale/origin-center",
      near(sc.closed.ox, sc.closed.w / 2 / 0.8) && near(sc.closed.oy, sc.closed.h / 2 / 0.8),
      `origin (${sc.closed.ox}, ${sc.closed.oy}) vs box (${sc.closed.w}x${sc.closed.h})`,
    );
  } else {
    check("scale/reduced-transform", sc.closed.transform === "none", `got ${sc.closed.transform}`);
    check("scale/reduced-transition", !sc.closed.transitionProperty.includes("transform"), `got ${sc.closed.transitionProperty}`);
  }
  check("scale/settled-open", (sc.open.transform === "matrix(1, 0, 0, 1, 0, 0)" || sc.open.transform === "none") && sc.open.opacity === "1", `got ${JSON.stringify(sc.open)}`);

  // 3. Full-screen dialog with explicit animation: 'scale': must NOT apply .mtrl-dialog--scale
  const fs = await inspectCase({ title: "New event", content: "Details", size: "fullscreen", animation: "scale" });
  check("fullscreen+scale/has-fullscreen", fs.closed.hasFullscreenClass, "missing .mtrl-dialog--fullscreen");
  check("fullscreen+scale/no-scale-class", !fs.closed.hasScaleClass, "unexpected .mtrl-dialog--scale on fullscreen dialog");
  if (reducedMotion === "no-preference") {
    check("fullscreen+scale/closed-transform", fs.closed.transform === "matrix(1, 0, 0, 1, 0, 24)", `got ${fs.closed.transform}`);
  } else {
    check("fullscreen+scale/reduced-transform", fs.closed.transform === "none", `got ${fs.closed.transform}`);
  }
  check("fullscreen+scale/settled-open", (fs.open.transform === "matrix(1, 0, 0, 1, 0, 0)" || fs.open.transform === "none") && fs.open.opacity === "1", `got ${JSON.stringify(fs.open)}`);

  // 4. Other explicit animation classes still attach on basic dialogs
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
console.log("DIALOG #875 CHECK PASSED (default, explicit scale, fullscreen+scale, reduced-motion; chromium + webkit)");
