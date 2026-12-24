/**
 * Drift check for the Select family (#1040–#1048) against M3 "Text field - Select" tokens.
 *
 * Runs across Chromium and WebKit, in both LTR and CSS-RTL (`style="direction: rtl"`):
 *   #1040: caret-color on focused filled/outlined select (Primary) & error-focus (Error)
 *   #1041: outlined select field container backgroundColor (Expressive outlined text field: transparent; #1949)
 *   #1042: hovered select label color (baseline: Material select table OnSurface; filled/outlined: Expressive text field OnSurfaceVariant)
 *   #1043: focused outlined select outline width (Expressive outlined text field 1px; the 3px baseline table no longer applies)
 *   #1044: open select menu option label typography (LabelLarge: 14px / 20px / 0.1px / 500)
 *   #1045: open select menu option leading icon size (24x24px)
 *   #1046: open select menu selected option container color (baseline variant: baseline SurfaceContainerHighest; filled/outlined vertical: TertiaryContainer)
 *   #1047: focused select trailing icon color (baseline: Material select table Primary; filled/outlined: Expressive text field OnSurfaceVariant)
 *   #1048: populated outlined select floated label painted line-height (16px)
 */
import assert from "node:assert/strict";
import { resolve } from "node:path";
import { webkit, type Page } from "playwright";
import * as sass from "sass";
import { launchChromium } from "./browser-profile";
import { settle } from "./browser-settle";
import { baseStyles, componentStyles } from "./style-manifest";
import type createSelect from "../src/components/select";

type SelectWindow = Window & {
  core: { createSelect: typeof createSelect };
  select?: ReturnType<typeof createSelect>;
};

const built = await Bun.build({
  entrypoints: [resolve("src/components/select/index.ts")],
  target: "browser",
});
assert(built.success, String(built.logs));
const entryDataUrl = `data:text/javascript;base64,${Buffer.from(await built.outputs[0].text()).toString("base64")}`;

const css = sass.compileString(
  [
    ...baseStyles,
    componentStyles["text-field"].source,
    componentStyles.menu.source,
    componentStyles.select.source,
  ]
    .map((s) => `@use "${s}";`)
    .join("\n"),
  { loadPaths: [resolve("src/styles")], logger: sass.Logger.silent },
).css;

const icon = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M4 4h16v16H4z"/></svg>';
const options = [
  { id: "0", text: "Option 1", icon },
  { id: "1", text: "Option 2", icon },
  { id: "2", text: "Option 3", icon },
];

const near = (actual: number, expected: number, tol = 0.25) => Math.abs(actual - expected) <= tol;

const runChecksOnPage = async (page: Page, engine: string, dir: "ltr" | "css-rtl") => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 900, height: 800 });
  const styleAttr = dir === "css-rtl" ? ' style="direction: rtl"' : "";
  await page.setContent(
    `<!doctype html><html data-theme="baseline" data-theme-mode="light"${styleAttr}><head></head><body style="padding:32px"></body></html>`,
  );
  await page.addStyleTag({ content: css });
  await page.evaluate(async (entry) => {
    (window as unknown as SelectWindow).core = { createSelect: (await import(entry)).default };
  }, entryDataUrl);

  // Read resolved baseline light theme role RGBs directly from computed styles
  const roles = await page.evaluate(() => {
    const probe = document.createElement("div");
    document.body.append(probe);
    const read = (token: string) => {
      probe.style.color = `var(--mtrl-sys-color-${token})`;
      return getComputedStyle(probe).color;
    };
    const out = {
      primary: read("primary"),
      error: read("error"),
      onSurface: read("on-surface"),
      onSurfaceVariant: read("on-surface-variant"),
      surfaceContainerHighest: read("surface-container-highest"),
      tertiaryContainer: read("tertiary-container"),
      onTertiaryContainer: read("on-tertiary-container"),
    };
    probe.remove();
    return out;
  });

  const failures: string[] = [];
  const check = (issue: string, ok: boolean, detail: string) => {
    if (!ok) failures.push(`${engine}/${dir} #${issue}: ${detail}`);
  };

  const mount = async (cfg: Record<string, unknown>) => {
    await page.evaluate(
      ({ cfg, options }) => {
        const w = window as unknown as SelectWindow;
        w.select?.destroy();
        document.body.replaceChildren();
        w.select = w.core.createSelect({
          options,
          label: "Country",
          supportingText: "Choose one",
          ...cfg,
        } as Parameters<typeof createSelect>[0]);
        document.body.append(w.select.element);
      },
      { cfg, options },
    );
  };

  for (const variant of ["baseline", "filled", "outlined"] as const) {
    // 1. Focus (closed) -> #1040 caret Primary, #1043 Expressive outlined 1px,
    // #1047 trailing icon (baseline: Material select table Primary; filled and
    // outlined: Expressive text field OnSurfaceVariant).
    await mount({ variant });
    await page.locator(".mtrl-select .mtrl-text-field__input").focus();
    await settle(page, { target: ".mtrl-select" });
    const focus = await page.evaluate(() => {
      const input = document.querySelector(".mtrl-select .mtrl-text-field__input")!;
      const outline = document.querySelector(".mtrl-select .mtrl-text-field__outline-leading");
      const iconSvg = document.querySelector(".mtrl-select .mtrl-text-field__trailing-icon svg")!;
      return {
        caret: getComputedStyle(input).caretColor,
        outlineWidth: outline ? getComputedStyle(outline).borderTopWidth : null,
        trailingColor: getComputedStyle(iconSvg).color,
      };
    });
    check("1040", focus.caret === roles.primary, `${variant}/focus caretColor=${focus.caret} expected ${roles.primary}`);
    if (variant === "outlined") {
      // #1043: filled and outlined follow the Expressive text field on purpose
      // (#1949), whose focused outline is 1px; the 3px baseline select table
      // value applies to the baseline variant only, which has no outline ring.
      check("1043", focus.outlineWidth === "1px", `outlined/focus outlineWidth=${focus.outlineWidth} expected 1px (Expressive outlined text field)`);
    }
    if (variant === "baseline") {
      // Material select table #1047: the baseline select's focused trailing icon is Primary.
      check("1047", focus.trailingColor === roles.primary, `${variant}/focus trailingIcon=${focus.trailingColor} expected ${roles.primary} (Material select table #1047)`);
    } else {
      // Filled and outlined follow the Expressive text field (#1949): the focused
      // trailing icon keeps OnSurfaceVariant, so #1047 no longer applies there.
      check("1047", focus.trailingColor === roles.onSurfaceVariant, `${variant}/focus trailingIcon=${focus.trailingColor} expected ${roles.onSurfaceVariant} (Expressive text field)`);
    }

    // 2. Error-focus -> #1040 caret Error
    await mount({ variant, error: true });
    await page.locator(".mtrl-select .mtrl-text-field__input").focus();
    await page.waitForTimeout(100);
    const errCaret = await page.evaluate(() =>
      getComputedStyle(document.querySelector(".mtrl-select .mtrl-text-field__input")!).caretColor,
    );
    check("1040", errCaret === roles.error, `${variant}/error-focus caretColor=${errCaret} expected ${roles.error}`);

    // 3. Rest -> #1041: filled and outlined follow the Expressive outlined text
    // field (#1949), which draws only the outline and has no field container
    // fill; the SurfaceContainerHighest baseline select container applies to
    // the baseline variant only.
    await mount({ variant });
    if (variant === "outlined") {
      const fieldBg = await page.evaluate(() =>
        getComputedStyle(document.querySelector(".mtrl-select .mtrl-text-field__field")!).backgroundColor,
      );
      const transparent = fieldBg === "transparent" || /^rgba\(0, 0, 0, 0\)$/.test(fieldBg);
      check("1041", transparent, `outlined/rest fieldBg=${fieldBg} expected transparent (Expressive outlined text field)`);
    }

    // 4. Hover -> #1042 hovered label: baseline keeps Material select table
    // OnSurface; filled and outlined follow Expressive text field OnSurfaceVariant.
    await page.locator(".mtrl-select .mtrl-text-field__field").hover();
    await page.waitForTimeout(100);
    const hoverLabel = await page.evaluate(() =>
      getComputedStyle(document.querySelector(".mtrl-select .mtrl-text-field__label")!).color,
    );
    if (variant === "baseline") {
      check("1042", hoverLabel === roles.onSurface, `${variant}/hover labelColor=${hoverLabel} expected ${roles.onSurface} (Material select table #1042)`);
    } else {
      check("1042", hoverLabel === roles.onSurfaceVariant, `${variant}/hover labelColor=${hoverLabel} expected ${roles.onSurfaceVariant} (Expressive text field)`);
    }

    // 5. Open popup (populated value="1") -> #1044 option label LabelLarge, #1045 icon 24px, #1046 vertical keeps TertiaryContainer/OnTertiaryContainer, #1048 outlined populated label lineHeight 16px
    await mount({ variant, value: "1" });
    await page.evaluate(() => (window as unknown as SelectWindow).select!.open("keyboard"));
    await page.waitForTimeout(400);
    const popup = await page.evaluate(() => {
      const optText = document.querySelector(".mtrl-select__menu .mtrl-menu__item[data-id='0'] .mtrl-menu__item-text")!;
      const optIcon = document.querySelector(".mtrl-select__menu .mtrl-menu__item[data-id='0'] .mtrl-menu__item-icon")!;
      const selected = document.querySelector(".mtrl-select__menu .mtrl-menu__item--selected")!;
      const label = document.querySelector(".mtrl-select .mtrl-text-field__label")!;
      const csText = getComputedStyle(optText);
      const csLabel = getComputedStyle(label);
      const csSelected = getComputedStyle(selected);
      const scale = new DOMMatrixReadOnly(csLabel.transform).a || 1;
      const rectIcon = optIcon.getBoundingClientRect();
      return {
        fontSize: Number.parseFloat(csText.fontSize),
        lineHeight: Number.parseFloat(csText.lineHeight),
        letterSpacing: Number.parseFloat(csText.letterSpacing) || 0,
        fontWeight: Number.parseInt(csText.fontWeight, 10),
        iconWidth: rectIcon.width,
        iconHeight: rectIcon.height,
        selectedBg: csSelected.backgroundColor,
        selectedColor: csSelected.color,
        labelPaintedLineHeight: Number.parseFloat(csLabel.lineHeight) * scale,
      };
    });
    check(
      "1044",
      near(popup.fontSize, 14) && near(popup.lineHeight, 20) && near(popup.letterSpacing, 0.1) && popup.fontWeight === 500,
      `${variant}/popup optionText=${popup.fontSize}px/${popup.lineHeight}px/${popup.letterSpacing}px/w${popup.fontWeight} expected 14/20/0.1/500`,
    );
    check(
      "1045",
      near(popup.iconWidth, 24) && near(popup.iconHeight, 24),
      `${variant}/popup optionIcon=${popup.iconWidth}x${popup.iconHeight} expected 24x24`,
    );
    if (variant === "baseline") {
      // The baseline variant defaults its popup to the baseline menu (#1949):
      // selected option SurfaceContainerHighest / OnSurface.
      check(
        "1046",
        popup.selectedBg === roles.surfaceContainerHighest && popup.selectedColor === roles.onSurface,
        `${variant}/popup-baseline selected=${popup.selectedBg}/${popup.selectedColor} expected ${roles.surfaceContainerHighest}/${roles.onSurface}`,
      );
    } else {
      check(
        "1046",
        popup.selectedBg === roles.tertiaryContainer && popup.selectedColor === roles.onTertiaryContainer,
        `${variant}/popup (vertical) selected=${popup.selectedBg}/${popup.selectedColor} expected ${roles.tertiaryContainer}/${roles.onTertiaryContainer}`,
      );
    }
    if (variant === "outlined") {
      check(
        "1048",
        near(popup.labelPaintedLineHeight, 16),
        `outlined/popup labelPaintedLineHeight=${popup.labelPaintedLineHeight.toFixed(2)}px expected 16px`,
      );
    }

    // 6. Open baseline popup -> #1046 baseline select menu selected option paints SurfaceContainerHighest / OnSurface
    await mount({ variant, value: "1", menu: { variant: "baseline" } });
    await page.evaluate(() => (window as unknown as SelectWindow).select!.open("keyboard"));
    await page.waitForTimeout(400);
    const baselinePopup = await page.evaluate(() => {
      const selected = document.querySelector(".mtrl-select__menu .mtrl-menu__item--selected")!;
      const cs = getComputedStyle(selected);
      return { selectedBg: cs.backgroundColor, selectedColor: cs.color };
    });
    check(
      "1046",
      baselinePopup.selectedBg === roles.surfaceContainerHighest && baselinePopup.selectedColor === roles.onSurface,
      `${variant}/popup-baseline selected=${baselinePopup.selectedBg}/${baselinePopup.selectedColor} expected ${roles.surfaceContainerHighest}/${roles.onSurface}`,
    );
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
    for (const dir of ["ltr", "css-rtl"] as const) {
      const page =
        engine === "chromium"
          ? await (handle as Awaited<ReturnType<typeof launchChromium>>).newPage()
          : await (handle as Awaited<ReturnType<typeof webkit.launch>>).newPage();
      try {
        allFailures.push(...(await runChecksOnPage(page, engine, dir)));
      } finally {
        await page.close();
      }
    }
  } finally {
    await handle.close();
  }
}

if (allFailures.length > 0) {
  console.error(`SELECT DRIFT CHECK FAILED (${allFailures.length} failures):`);
  for (const f of allFailures) console.error(`  - ${f}`);
  process.exit(1);
}
console.log("SELECT DRIFT CHECK PASSED (all #1040-#1048, chromium + webkit, ltr + css-rtl)");
