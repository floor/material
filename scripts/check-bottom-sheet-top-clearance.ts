/**
 * Bottom sheet expanded top clearance across Chromium, Firefox and WebKit.
 *
 * M3 bottom-sheets specs ("Measurements", read 2026-12-27):
 * https://m3.material.io/components/bottom-sheets/specs
 * - Top margin: 72dp (compact windows <= 640dp)
 * - Top margin (window width > 640dp): 56dp
 *
 * While the top clearance holds, an expanded sheet stops short of the top
 * edge, `mtrl-bottom-sheet--full-height` stays off, and the top corners keep
 * their 28dp extra-large radius. Short sheets also stay rounded.
 *
 * bun run scripts/check-bottom-sheet-top-clearance.ts
 */
import assert from "node:assert/strict";
import * as sass from "sass";
import { firefox, webkit, type Browser, type BrowserContext } from "playwright";
import { launchChromium } from "./browser-profile";

const css = sass.compileString(`@use 'components/bottom-sheet';`, {
  loadPaths: ["src/styles"],
}).css;

const bundle = await Bun.build({
  entrypoints: ["src/components/bottom-sheet/index.ts", "src/elements/bottom-sheet.ts"],
  naming: "[dir]/[name].[ext]",
  target: "browser",
});
assert(bundle.success, String(bundle.logs));

const toDataUri = async (suffix: string): Promise<string> => {
  const output = bundle.outputs.find((file) => file.path.endsWith(suffix));
  assert(output, `Missing browser bundle: ${suffix}`);
  return `data:text/javascript;base64,${Buffer.from(await output.text()).toString("base64")}`;
};

const factoryUri = await toDataUri("/components/bottom-sheet/index.js");
const elementUri = await toDataUri("/elements/bottom-sheet.js");

interface Reading {
  label: string;
  top: number;
  height: number;
  fullHeight: boolean;
  topLeftRadius: string;
  topRightRadius: string;
}

const checkEngine = async (engine: "chromium" | "firefox" | "webkit") => {
  let browser: Browser | undefined;
  let context: BrowserContext;
  if (engine === "chromium") {
    context = await launchChromium({ headless: true, viewport: { width: 400, height: 700 } });
  } else {
    browser = await (engine === "firefox" ? firefox : webkit).launch({ headless: true });
    context = await browser.newContext({ viewport: { width: 400, height: 700 } });
  }

  try {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));

    await page.setContent("<!doctype html><html><body style='margin:0'></body></html>");
    await page.addStyleTag({ content: css });
    await page.evaluate(async ({ factoryUri, elementUri, css }) => {
      const { createBottomSheet } = await import(factoryUri) as typeof import("../src/components/bottom-sheet");
      const { defineBottomSheet } = await import(elementUri) as typeof import("../src/elements/bottom-sheet");
      defineBottomSheet();
      const w = window as unknown as Record<string, unknown>;
      w.__createBottomSheet = createBottomSheet;
      w.__sheetCss = css;
    }, { factoryUri, elementUri, css });

    const measureCase = async (opts: {
      viewport: { width: number; height: number };
      api: "factory" | "element";
      variant: "modal" | "standard";
      mode: "direct-expand" | "partial-then-expand" | "short-expand" | "partial";
      reducedMotion: boolean;
    }): Promise<Reading> => {
      await page.emulateMedia({ reducedMotion: opts.reducedMotion ? "reduce" : "no-preference" });
      await page.setViewportSize(opts.viewport);
      return await page.evaluate(async ({ api, variant, mode, label }) => {
        const w = window as unknown as {
          __createBottomSheet: typeof import("../src/components/bottom-sheet").createBottomSheet;
          __sheetCss: string;
          __cleanup?: () => void;
        };
        w.__cleanup?.();
        document.body.replaceChildren();

        const tallHtml = `<div style="height:2000px">Tall content</div>`;
        const shortHtml = `<p style="margin:0;height:80px">Short content</p>`;
        const html = mode === "short-expand" ? shortHtml : tallHtml;

        let rootEl: HTMLElement;
        let containerEl: HTMLElement;
        let expandAction: () => void;
        let cleanup: () => void;

        if (api === "factory") {
          const sheet = w.__createBottomSheet({
            variant,
            title: "Sheet",
            content: html,
          });
          document.body.append(sheet.element);
          rootEl = sheet.element;
          containerEl = sheet.element.querySelector(".mtrl-bottom-sheet__container") as HTMLElement;
          if (mode === "partial" || mode === "partial-then-expand") sheet.open();
          else sheet.expand();
          expandAction = () => sheet.expand();
          cleanup = () => sheet.destroy();
        } else {
          const host = document.createElement("m-bottom-sheet");
          host.setAttribute("variant", variant);
          if (variant === "modal") host.setAttribute("modal", "");
          host.setAttribute("headline", "Sheet");
          host.innerHTML = html;
          document.body.append(host);
          const style = document.createElement("style");
          style.textContent = w.__sheetCss;
          host.shadowRoot!.append(style);
          if (mode === "partial" || mode === "partial-then-expand") {
            host.setAttribute("open", "");
          } else {
            host.setAttribute("expanded", "");
            host.setAttribute("open", "");
          }
          rootEl = host.shadowRoot!.querySelector(".mtrl-bottom-sheet") as HTMLElement;
          containerEl = rootEl.querySelector(".mtrl-bottom-sheet__container") as HTMLElement;
          expandAction = () => host.setAttribute("expanded", "");
          cleanup = () => host.remove();
        }
        w.__cleanup = cleanup;

        const settleBox = async () => {
          await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
          for (let i = 0; i < 6; i += 1) {
            const anims = containerEl.getAnimations?.() ?? [];
            if (anims.length) {
              await Promise.all(anims.map((a) => a.finished.catch(() => {})));
            }
            const before = containerEl.getBoundingClientRect().top;
            await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
            const after = containerEl.getBoundingClientRect().top;
            if (Math.abs(after - before) < 0.5 && (containerEl.getAnimations?.() ?? []).length === 0) break;
          }
        };

        await settleBox();
        if (mode === "partial-then-expand") {
          expandAction();
          await settleBox();
        }

        const rect = containerEl.getBoundingClientRect();
        const computed = getComputedStyle(containerEl);
        return {
          label,
          top: Math.round(rect.top * 10) / 10,
          height: Math.round(rect.height * 10) / 10,
          fullHeight: rootEl.classList.contains("mtrl-bottom-sheet--full-height"),
          topLeftRadius: computed.borderTopLeftRadius,
          topRightRadius: computed.borderTopRightRadius,
        };
      }, {
        api: opts.api,
        variant: opts.variant,
        mode: opts.mode,
        label: `${engine} ${opts.viewport.width}x${opts.viewport.height} ${opts.api} ${opts.variant} ${opts.mode}${opts.reducedMotion ? " (reduced)" : ""}`,
      });
    };

    const failures: string[] = [];
    const check = (cond: boolean, msg: string) => {
      if (!cond) failures.push(msg);
    };

    for (const [width, expectedClearance] of [[400, 72], [800, 56]] as const) {
      for (const api of ["factory", "element"] as const) {
        for (const variant of ["modal", "standard"] as const) {
          for (const mode of ["direct-expand", "partial-then-expand"] as const) {
            const r = await measureCase({
              viewport: { width, height: 700 },
              api,
              variant,
              mode,
              reducedMotion: mode === "direct-expand",
            });
            check(
              Math.abs(r.top - expectedClearance) <= 1,
              `${r.label}: expected top clearance ${expectedClearance}px, got ${r.top}px (height=${r.height}px)`,
            );
            check(!r.fullHeight, `${r.label}: expected --full-height off, got true`);
            check(
              r.topLeftRadius === "28px" && r.topRightRadius === "28px",
              `${r.label}: expected 28px top corners, got ${r.topLeftRadius}/${r.topRightRadius}`,
            );
          }
        }
      }

      const shortReading = await measureCase({
        viewport: { width, height: 700 },
        api: "factory",
        variant: "modal",
        mode: "short-expand",
        reducedMotion: true,
      });
      check(
        shortReading.top > expectedClearance,
        `${shortReading.label}: short sheet top ${shortReading.top}px should be > ${expectedClearance}px`,
      );
      check(!shortReading.fullHeight, `${shortReading.label}: short sheet --full-height should be off`);
      check(
        shortReading.topLeftRadius === "28px" && shortReading.topRightRadius === "28px",
        `${shortReading.label}: short sheet corners should be 28px, got ${shortReading.topLeftRadius}/${shortReading.topRightRadius}`,
      );
    }

    // Resize while expanded: 400 -> 800 -> 400 tracks 72 -> 56 -> 72 with --full-height off
    const rCompact = await measureCase({
      viewport: { width: 400, height: 700 },
      api: "factory",
      variant: "modal",
      mode: "direct-expand",
      reducedMotion: true,
    });
    check(Math.abs(rCompact.top - 72) <= 1 && !rCompact.fullHeight, `${engine} resize start 400px: top=${rCompact.top} fullHeight=${rCompact.fullHeight}`);
    await page.setViewportSize({ width: 800, height: 700 });
    const rWide = await page.evaluate(async () => {
      await new Promise<void>((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())));
      const rootEl = document.querySelector(".mtrl-bottom-sheet") as HTMLElement;
      const box = rootEl.querySelector(".mtrl-bottom-sheet__container") as HTMLElement;
      return {
        top: Math.round(box.getBoundingClientRect().top * 10) / 10,
        fullHeight: rootEl.classList.contains("mtrl-bottom-sheet--full-height"),
      };
    });
    check(Math.abs(rWide.top - 56) <= 1 && !rWide.fullHeight, `${engine} resize 400->800: expected 56px/false, got ${rWide.top}px/${rWide.fullHeight}`);

    // Partial state remains capped at 50%
    const partial = await measureCase({
      viewport: { width: 400, height: 700 },
      api: "factory",
      variant: "modal",
      mode: "partial",
      reducedMotion: true,
    });
    check(Math.abs(partial.top - 350) <= 1, `${partial.label}: expected partial top ~350px, got ${partial.top}px`);

    assert.equal(errors.length, 0, `${engine} pageerror: ${errors.join("\n")}`);
    if (failures.length > 0) {
      console.error(`${engine}: ${failures.length} failure(s):\n  ${failures.slice(0, 6).join("\n  ")}`);
      return failures;
    }
    console.log(`${engine}: expanded clearance 72px (<=640) / 56px (>640), full-height off, 28px corners ok`);
    return [];
  } finally {
    await context.close();
    await browser?.close();
  }
};

const allFailures: string[] = [];
for (const engine of ["chromium", "firefox", "webkit"] as const) {
  allFailures.push(...(await checkEngine(engine)));
}

assert.equal(allFailures.length, 0, `Bottom sheet top clearance failed (${allFailures.length} total)`);
console.log("Bottom sheet top clearance check passed.");
