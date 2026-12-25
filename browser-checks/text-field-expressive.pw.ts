// The text field's M3 Expressive variants and states, rendered from the
// component stylesheet in Chromium and WebKit.
//
// Variants: filled (default), outlined and baseline. States: rest, hover,
// focus, error and disabled, and the ten states of the m3.material.io text
// fields specs (enabled, focused, hovered, error and disabled; each empty and
// populated, with focused populated typed through the keyboard). For each it
// measures geometry (corner radii, active indicator, label position, paddings)
// and colour: container colour and state layers, label, input, leading and
// trailing icons, supporting text, and the outlined border colour and width.
//
// Expected colour values come from the M3 Expressive style: Compose material3
// 1.6.0-alpha02 `tonalTextFieldColors` / `tonalOutlinedTextFieldColors`
// (`TextFieldDefaults.kt:736-821, 1614-1697`) and the m3.material.io
// text-fields specs colour roles and state images (read 2026-12-18):
//   - filled container surface-container at rest/focus, hover += on-surface
//     8% layer, error error-container, disabled on-surface 10%; no focus
//     state layer;
//   - outlined border outline-variant 1px at rest/focus/hover, error error,
//     disabled on-surface 12%; hover adds an on-surface 8% layer; focused
//     keeps the rest width and colour (no 3px primary focus outline);
//   - disabled label, icons and supporting text on-surface 38% (the state
//     image composite), supporting text on-surface-variant.
// The baseline token table and DSDB snapshot carry the baseline values
// (Outline/Primary 3dp focus, OnSurface hover) and stay with the `baseline`
// variant and the 3.16 opt-in (the select's `baseline` variant uses them too).
//
// The 3.16 compatibility opt-in is checked alongside, since it keeps the
// baseline appearance.
//
// Converted from scripts/check-text-field-expressive.ts: the bundle and the
// Sass compile run before the tests; `run` is unchanged and takes what the
// script's launch returned, Chromium with its viewport, WebKit without one.
import assert from "node:assert/strict";
import { resolve } from "node:path";
import * as sass from "sass";
import type createTextField from "../src/components/text-field";
import { settle } from "../scripts/browser-settle";
import { baseStyles, componentStyles } from "../scripts/style-manifest";
import { engines, test, type Browser, type BrowserContext } from "./fixtures";

type FieldWindow = Window & {
  createTextField: typeof createTextField;
};
let dataUrl: string;
let css: string;

test.beforeAll(async () => {
  const built = await Bun.build({
    entrypoints: [resolve("src/components/text-field/index.ts")],
    target: "browser",
  });
  assert(built.success, String(built.logs));
  dataUrl = `data:text/javascript;base64,${Buffer.from(await built.outputs[0].text()).toString("base64")}`;

  css = sass.compileString(
    [...baseStyles, componentStyles["text-field"].source]
      .map(s => `@use "${s}";`)
      .concat('@use "compat/3.16" as compatibility;')
      .join("\n"),
    { loadPaths: [resolve("src/styles")], logger: sass.Logger.silent },
  ).css;
});

const STATES = ["rest", "hover", "focus", "error", "disabled"] as const;
type Variant = "filled" | "outlined" | "baseline";
type State = (typeof STATES)[number];

type Reading = {
  roles: Record<string, string>;
  radius: [string, string, string, string];
  background: string;
  backgroundImage: string;
  borderBottom: [string, string];
  inputColor: string;
  inputOpacity: string;
  before: { content: string; height: string; opacity: string; color: string };
  labelColor: string;
  labelOpacity: string;
  labelCentre: number;
  labelTop: number;
  labelLeft: number;
  inputPaddingLeft: string;
  supportPaddingLeft: string;
  supportLineHeight: string;
  supportingColor: string;
  supportingOpacity: string;
  helperColor: string;
  leadingColor: string;
  leadingOpacity: string;
  trailingColor: string;
  trailingOpacity: string;
  notch: { radius: [string, string, string, string]; width: [string, string, string, string]; color: [string, string, string, string] } | null;
  leadingDisplay: string | null;
  trailingDisplay: string | null;
  leadingWidth: string | null;
};

const read = async (page: import("playwright").Page): Promise<Reading> => page.evaluate(() => {
  const root = document.querySelector<HTMLElement>(".mtrl-text-field")!;
  const field = root.querySelector<HTMLElement>(".mtrl-text-field__field")!;
  const input = root.querySelector<HTMLElement>(".mtrl-text-field__input")!;
  const label = root.querySelector<HTMLElement>(".mtrl-text-field__label")!;
  const supporting = root.querySelector<HTMLElement>(".mtrl-text-field__supporting")!;
  const helper = root.querySelector<HTMLElement>(".mtrl-text-field__helper");
  const leadingIcon = root.querySelector<HTMLElement>(".mtrl-text-field__leading-icon");
  const trailingIcon = root.querySelector<HTMLElement>(".mtrl-text-field__trailing-icon");
  const notch = root.querySelector<HTMLElement>(".mtrl-text-field__outline-notch");
  const leading = root.querySelector<HTMLElement>(".mtrl-text-field__outline-leading");
  const trailing = root.querySelector<HTMLElement>(".mtrl-text-field__outline-trailing");

  const role = (name: string, alpha?: number): string => {
    const probe = document.createElement("i");
    probe.style.color = alpha === undefined
      ? `var(--mtrl-sys-color-${name})`
      : `color-mix(in srgb, var(--mtrl-sys-color-${name}) ${Number((alpha * 100).toFixed(4))}%, transparent)`;
    document.body.append(probe);
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  };
  const roles: Record<string, string> = {
    "surface-container": role("surface-container"),
    "surface-container-highest": role("surface-container-highest"),
    outline: role("outline"),
    "outline-variant": role("outline-variant"),
    "on-surface-variant": role("on-surface-variant"),
    "on-surface": role("on-surface"),
    primary: role("primary"),
    error: role("error"),
    "error-container": role("error-container"),
    "on-error-container": role("on-error-container"),
    "on-surface@0.08": role("on-surface", 0.08),
    "on-surface@0.1": role("on-surface", 0.1),
    "on-surface@0.04": role("on-surface", 0.04),
    "on-surface@0.12": role("on-surface", 0.12),
    "on-surface@0.38": role("on-surface", 0.38),
  };

  const inputStyle = getComputedStyle(input);
  const before = getComputedStyle(field, "::before");
  const labelStyle = getComputedStyle(label);
  const fieldBox = field.getBoundingClientRect();
  const rootBox = root.getBoundingClientRect();
  const labelBox = label.getBoundingClientRect();
  const supportStyle = getComputedStyle(supporting);
  const helperStyle = helper ? getComputedStyle(helper) : null;
  const leadingIconStyle = leadingIcon ? getComputedStyle(leadingIcon) : null;
  const trailingIconStyle = trailingIcon ? getComputedStyle(trailingIcon) : null;
  const notchStyle = notch ? getComputedStyle(notch) : null;
  const r = (value: number) => Math.round(value * 100) / 100;
  return {
    roles,
    radius: [
      inputStyle.borderTopLeftRadius,
      inputStyle.borderTopRightRadius,
      inputStyle.borderBottomRightRadius,
      inputStyle.borderBottomLeftRadius,
    ],
    background: inputStyle.backgroundColor,
    backgroundImage: inputStyle.backgroundImage,
    borderBottom: [inputStyle.borderBottomWidth, inputStyle.borderBottomColor],
    inputColor: inputStyle.color,
    inputOpacity: inputStyle.opacity,
    before: {
      content: before.content,
      height: before.height,
      opacity: before.opacity,
      color: before.backgroundColor,
    },
    labelColor: labelStyle.color,
    labelOpacity: labelStyle.opacity,
    labelCentre: r(labelBox.top + labelBox.height / 2 - fieldBox.top),
    labelTop: r(labelBox.top - fieldBox.top),
    labelLeft: r(labelBox.left - rootBox.left),
    inputPaddingLeft: inputStyle.paddingLeft,
    supportPaddingLeft: supportStyle.paddingLeft,
    supportLineHeight: supportStyle.lineHeight,
    supportingColor: supportStyle.color,
    supportingOpacity: supportStyle.opacity,
    helperColor: helperStyle?.color ?? "",
    leadingColor: leadingIconStyle?.color ?? "",
    leadingOpacity: leadingIconStyle?.opacity ?? "",
    trailingColor: trailingIconStyle?.color ?? "",
    trailingOpacity: trailingIconStyle?.opacity ?? "",
    notch: notchStyle ? {
      radius: [
        notchStyle.borderTopLeftRadius,
        notchStyle.borderTopRightRadius,
        notchStyle.borderBottomRightRadius,
        notchStyle.borderBottomLeftRadius,
      ],
      width: [
        notchStyle.borderTopWidth,
        notchStyle.borderRightWidth,
        notchStyle.borderBottomWidth,
        notchStyle.borderLeftWidth,
      ],
      color: [
        notchStyle.borderTopColor,
        notchStyle.borderRightColor,
        notchStyle.borderBottomColor,
        notchStyle.borderLeftColor,
      ],
    } : null,
    leadingDisplay: leading ? getComputedStyle(leading).display : null,
    trailingDisplay: trailing ? getComputedStyle(trailing).display : null,
    leadingWidth: leading ? getComputedStyle(leading).borderTopWidth : null,
  };
});

const transparent = (color: string): boolean => color === "rgba(0, 0, 0, 0)" || color === "transparent";

async function run(browser: Browser | BrowserContext, engine: string): Promise<string[]> {
  const failures: string[] = [];
  const check = (ok: boolean, message: string): void => {
    if (!ok) failures.push(`${engine}: ${message}`);
  };
  const approx = (actual: number, expected: number, tolerance: number, message: string): void => {
    check(Math.abs(actual - expected) <= tolerance, `${message}: ${actual} vs ${expected}`);
  };
  const page = await browser.newPage();
  await page.setViewportSize({ width: 800, height: 600 });
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.setContent(`<!doctype html><html data-theme="baseline" data-theme-mode="light"><body style="padding:32px"></body></html>`);
    await page.addStyleTag({ content: css });
    await page.evaluate(async entry => {
      (window as unknown as FieldWindow).createTextField = (await import(entry)).default;
    }, dataUrl);

    const mount = async (variant: Variant, state: State, compat = false): Promise<boolean> => {
      const supported = await page.evaluate(({ variant, state, compat }) => {
        const host = document.createElement("div");
        host.id = "host";
        if (compat) host.setAttribute("data-material-compat", "3.16");
        document.body.replaceChildren(host);
        const field = (window as unknown as FieldWindow).createTextField({
          variant,
          label: "Name",
          supportingText: "Help",
          error: state === "error",
          disabled: state === "disabled",
        } as never);
        field.element.style.width = "280px";
        host.append(field.element);
        return field.getVariant() === variant;
      }, { variant, state, compat });
      if (!supported) return false;
      // Clear any pointer left on the previous field so only the state under
      // test applies.
      if (state !== "hover") await page.mouse.move(0, 0);
      await settle(page, { target: ".mtrl-text-field" });
      if (state === "hover") await page.locator(".mtrl-text-field").hover();
      if (state === "focus") await page.locator(".mtrl-text-field__input").focus();
      await settle(page, { target: ".mtrl-text-field" });
      return true;
    };

    // ---- filled (M3 Expressive) ----
    for (const state of STATES) {
      assert.ok(await mount("filled", state));
      const r = await read(page);
      const id = `filled ${state}`;
      check(r.radius.every(v => v === "16px"), `${id} corners ${r.radius.join(" ")} expected 16px on all four`);
      check(r.borderBottom[0] === "0px", `${id} active indicator border ${r.borderBottom[0]} expected 0px`);
      check(r.before.height === "0px", `${id} active indicator pseudo height ${r.before.height} expected 0px`);
      if (state === "disabled") {
        check(r.background === r.roles["on-surface@0.1"], `${id} container ${r.background} expected on-surface 0.1`);
        check(r.labelColor === r.roles["on-surface"] && r.labelOpacity === "0.38", `${id} label ${r.labelColor}/${r.labelOpacity} expected on-surface at 0.38`);
        approx(r.labelCentre, 28, 0.5, `${id} resting label centre`);
      } else {
        const expectedContainer = state === "error" ? r.roles["error-container"] : r.roles["surface-container"];
        check(r.background === expectedContainer, `${id} container ${r.background} expected ${state === "error" ? "error-container" : "surface-container"}`);
        if (state === "error") {
          check(r.labelColor === r.roles.error, `${id} label ${r.labelColor} expected error`);
        } else {
          check(r.labelColor === r.roles["on-surface-variant"], `${id} label ${r.labelColor} expected on-surface-variant`);
        }
        if (state === "focus") {
          approx(r.labelTop, 8, 0.75, `${id} floated label top`);
          approx(r.labelCentre, 16, 0.75, `${id} floated label centre`);
        } else {
          approx(r.labelCentre, 28, 0.5, `${id} resting label centre`);
        }
        const layer = `linear-gradient(${r.roles["on-surface@0.08"]}, ${r.roles["on-surface@0.08"]})`;
        if (state === "hover") {
          check(r.backgroundImage === layer, `${id} hover layer ${r.backgroundImage} expected ${layer}`);
        } else {
          check(r.backgroundImage === "none", `${id} layer ${r.backgroundImage} expected none`);
        }
      }
      // M3 measurements table: expressive 16dp field padding and supporting
      // inset, 12dp supporting text height.
      check(r.inputPaddingLeft === "16px", `${id} field padding ${r.inputPaddingLeft} expected 16px`);
      approx(r.labelLeft, 16, 0.75, `${id} label inset`);
      check(r.supportPaddingLeft === "16px", `${id} supporting inset ${r.supportPaddingLeft} expected 16px`);
      check(r.supportLineHeight === "12px", `${id} supporting height ${r.supportLineHeight} expected 12px`);
    }

    // ---- outlined (M3 Expressive) ----
    for (const state of STATES) {
      assert.ok(await mount("outlined", state));
      const r = await read(page);
      const id = `outlined ${state}`;
      check(transparent(r.background), `${id} container ${r.background} expected transparent`);
      check(r.before.content === "none", `${id} active indicator pseudo content ${r.before.content} expected none`);
      check(r.leadingDisplay === "none" && r.trailingDisplay === "none", `${id} outline segments ${r.leadingDisplay}/${r.trailingDisplay} expected none`);
      check(r.notch !== null, `${id} outline notch missing`);
      if (!r.notch) continue;
      check(r.notch.radius.every(v => v === "16px"), `${id} outline radii ${r.notch.radius.join(" ")} expected 16px`);
      const expectedWidth = "1px";
      check(r.notch.width.every(v => v === expectedWidth), `${id} outline widths ${r.notch.width.join(" ")} expected ${expectedWidth}`);
      const expectedColor = state === "disabled" ? r.roles["on-surface@0.12"]
        : state === "error" ? r.roles.error
        : r.roles["outline-variant"];
      check(r.notch.color.every(v => v === expectedColor), `${id} outline colours ${r.notch.color.join(" ")} expected ${expectedColor}`);
      const layer = `linear-gradient(${r.roles["on-surface@0.08"]}, ${r.roles["on-surface@0.08"]})`;
      if (state === "hover") {
        check(r.backgroundImage === layer, `${id} hover layer ${r.backgroundImage} expected ${layer}`);
      } else {
        check(r.backgroundImage === "none", `${id} layer ${r.backgroundImage} expected none`);
      }
      if (state === "disabled") {
        check(r.labelOpacity === "0.38", `${id} label opacity ${r.labelOpacity} expected 0.38`);
        approx(r.labelCentre, 28, 0.5, `${id} resting label centre`);
      } else {
        if (state === "error") {
          check(r.labelColor === r.roles.error, `${id} label ${r.labelColor} expected error`);
        } else {
          check(r.labelColor === r.roles["on-surface-variant"], `${id} label ${r.labelColor} expected on-surface-variant`);
        }
        if (state === "focus") {
          approx(r.labelTop, 8, 0.75, `${id} floated label top`);
          approx(r.labelCentre, 16, 0.75, `${id} floated label centre`);
        } else {
          approx(r.labelCentre, 28, 0.5, `${id} resting label centre`);
        }
      }
      check(r.inputPaddingLeft === "16px", `${id} field padding ${r.inputPaddingLeft} expected 16px`);
      approx(r.labelLeft, 16, 0.75, `${id} label inset`);
      check(r.supportPaddingLeft === "16px", `${id} supporting inset ${r.supportPaddingLeft} expected 16px`);
      check(r.supportLineHeight === "12px", `${id} supporting height ${r.supportLineHeight} expected 12px`);
    }

    // ---- baseline (M3 baseline filled) ----
    if (await mount("baseline", "rest")) {
      for (const state of STATES) {
        assert.ok(await mount("baseline", state));
        const r = await read(page);
        const id = `baseline ${state}`;
        check(r.radius[0] === "4px" && r.radius[1] === "4px" && r.radius[2] === "0px" && r.radius[3] === "0px",
          `${id} corners ${r.radius.join(" ")} expected 4px 4px 0px 0px`);
        // M3 measurements table: baseline 12dp field padding and supporting
        // inset, 16dp supporting height.
        check(r.inputPaddingLeft === "12px", `${id} field padding ${r.inputPaddingLeft} expected 12px`);
        approx(r.labelLeft, 12, 0.75, `${id} label inset`);
        check(r.supportPaddingLeft === "12px", `${id} supporting inset ${r.supportPaddingLeft} expected 12px`);
        check(r.supportLineHeight === "16px", `${id} supporting height ${r.supportLineHeight} expected 16px`);
        if (state === "disabled") {
          check(r.background === r.roles["on-surface@0.04"], `${id} container ${r.background} expected on-surface 0.04`);
          check(r.borderBottom[1] === r.roles["on-surface@0.38"], `${id} indicator ${r.borderBottom.join(" ")} expected on-surface 0.38`);
          check(r.labelOpacity === "0.38", `${id} label opacity ${r.labelOpacity} expected 0.38`);
          approx(r.labelCentre, 28, 0.5, `${id} resting label centre`);
        } else {
          check(r.background === r.roles["surface-container-highest"], `${id} container ${r.background} expected surface-container-highest`);
          check(r.borderBottom[0] === "1px", `${id} active indicator border ${r.borderBottom[0]} expected 1px`);
          if (state === "focus") {
            check(r.before.opacity === "1" && r.before.height === "2px", `${id} focus indicator ${r.before.opacity}/${r.before.height} expected 1/2px`);
            check(r.before.color === r.roles.primary, `${id} focus indicator colour ${r.before.color} expected primary`);
            check(r.labelColor === r.roles.primary, `${id} label ${r.labelColor} expected primary`);
            approx(r.labelTop, 8, 0.75, `${id} floated label top`);
            approx(r.labelCentre, 16, 0.75, `${id} floated label centre`);
          } else {
            check(r.before.opacity === "0", `${id} resting indicator pseudo opacity ${r.before.opacity} expected 0`);
            if (state === "hover") {
              check(r.borderBottom[1] === r.roles["on-surface"], `${id} hover indicator ${r.borderBottom[1]} expected on-surface`);
              check(r.labelColor === r.roles["on-surface-variant"], `${id} label ${r.labelColor} expected on-surface-variant`);
            } else if (state === "error") {
              check(r.borderBottom[1] === r.roles.error, `${id} error indicator ${r.borderBottom[1]} expected error`);
              check(r.labelColor === r.roles.error, `${id} label ${r.labelColor} expected error`);
            } else {
              check(r.borderBottom[1] === r.roles["on-surface-variant"], `${id} rest indicator ${r.borderBottom[1]} expected on-surface-variant`);
              check(r.labelColor === r.roles["on-surface-variant"], `${id} label ${r.labelColor} expected on-surface-variant`);
            }
            approx(r.labelCentre, 28, 0.5, `${id} resting label centre`);
          }
        }
      }
    } else {
      console.log(`${engine}: baseline variant unavailable on this tree; baseline assertions skipped.`);
    }

    // ---- 3.16 compatibility opt-in keeps the baseline appearance ----
    assert.ok(await mount("filled", "focus", true), "compat filled mount");
    const compatFilled = await read(page);
    check(compatFilled.radius[0] === "4px" && compatFilled.radius[1] === "4px" && compatFilled.radius[2] === "0px" && compatFilled.radius[3] === "0px",
      `compat filled corners ${compatFilled.radius.join(" ")} expected 4px 4px 0px 0px`);
    check(compatFilled.background === compatFilled.roles["surface-container-highest"], `compat filled container ${compatFilled.background} expected surface-container-highest`);
    check(compatFilled.before.height === "3px" && compatFilled.before.opacity === "1", `compat filled focus underline ${compatFilled.before.height}/${compatFilled.before.opacity} expected 3px/1`);
    check(compatFilled.labelColor === compatFilled.roles.primary, `compat filled focus label ${compatFilled.labelColor} expected primary`);
    assert.ok(await mount("outlined", "focus", true), "compat outlined mount");
    const compatOutlined = await read(page);
    check(compatOutlined.leadingDisplay === "block" && compatOutlined.trailingDisplay === "block", `compat outlined segments ${compatOutlined.leadingDisplay}/${compatOutlined.trailingDisplay} expected block`);
    check(compatOutlined.notch !== null && compatOutlined.notch.radius.every(v => v === "0px"), `compat outlined notch radii ${compatOutlined.notch?.radius.join(" ")} expected 0px`);
    check(compatOutlined.notch !== null && compatOutlined.notch.width[0] === "3px" && compatOutlined.notch.width[2] === "3px" && compatOutlined.leadingWidth === "3px",
      `compat outlined focus widths notch top/bottom ${compatOutlined.notch?.width[0]}/${compatOutlined.notch?.width[2]} leading ${compatOutlined.leadingWidth} expected 3px`);
    check(compatOutlined.labelColor === compatOutlined.roles.primary, `compat outlined focus label ${compatOutlined.labelColor} expected primary`);
    approx(compatOutlined.labelCentre, 0, 1, "compat outlined floated label centre");

    // ---- the ten states of the m3.material.io text-fields specs ----
    type SpecMode = "enabled" | "focused" | "hovered" | "error" | "disabled";
    const SPEC_STATES: { id: string; mode: SpecMode; populated: boolean }[] = [
      { id: "enabled-empty", mode: "enabled", populated: false },
      { id: "focused-empty", mode: "focused", populated: false },
      { id: "hovered-empty", mode: "hovered", populated: false },
      { id: "error-empty", mode: "error", populated: false },
      { id: "disabled-empty", mode: "disabled", populated: false },
      { id: "enabled-populated", mode: "enabled", populated: true },
      { id: "focused-populated", mode: "focused", populated: true },
      { id: "hovered-populated", mode: "hovered", populated: true },
      { id: "error-populated", mode: "error", populated: true },
      { id: "disabled-populated", mode: "disabled", populated: true },
    ];
    const icon = '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>';
    const mountSpec = async (variant: "filled" | "outlined", spec: { mode: SpecMode; populated: boolean }): Promise<void> => {
      await page.evaluate(({ variant, spec, icon }) => {
        const host = document.createElement("div");
        host.id = "host";
        document.body.replaceChildren(host);
        const field = (window as unknown as FieldWindow).createTextField({
          variant,
          label: "Label",
          supportingText: "Supporting text",
          leadingIcon: icon,
          trailingIcon: icon,
          value: spec.populated && spec.mode !== "focused" ? "Input" : undefined,
          error: spec.mode === "error",
          disabled: spec.mode === "disabled",
        } as never);
        field.element.style.width = "280px";
        host.append(field.element);
      }, { variant, spec, icon });
      await page.mouse.move(0, 0);
      await settle(page, { target: ".mtrl-text-field" });
      if (spec.mode === "hovered") await page.locator(".mtrl-text-field").hover();
      if (spec.mode === "focused") {
        await page.locator(".mtrl-text-field__input").focus();
        if (spec.populated) await page.keyboard.type("Input");
      }
      await settle(page, { target: ".mtrl-text-field" });
    };
    const describe = (color: string, roles: Record<string, string>): string => {
      const hit = Object.entries(roles).find(([, value]) => value === color);
      return hit ? `${hit[0]} ${color}` : color;
    };
    const expectColor = (actual: string, expected: string, roles: Record<string, string>, message: string): void => {
      check(actual === expected, `${message}: got ${describe(actual, roles)}, expected ${describe(expected, roles)}`);
    };
    const report: string[] = [];
    for (const variant of ["filled", "outlined"] as const) {
      for (const spec of SPEC_STATES) {
        await mountSpec(variant, spec);
        const r = await read(page);
        const id = `${variant} ${spec.id}`;
        const layer = `linear-gradient(${r.roles["on-surface@0.08"]}, ${r.roles["on-surface@0.08"]})`;
        if (variant === "filled") {
          const expectedBg = spec.mode === "disabled" ? r.roles["on-surface@0.1"]
            : spec.mode === "error" ? r.roles["error-container"]
            : r.roles["surface-container"];
          expectColor(r.background, expectedBg, r.roles, `${id} container`);
          check(r.backgroundImage === (spec.mode === "hovered" ? layer : "none"),
            `${id} state layer ${r.backgroundImage} expected ${spec.mode === "hovered" ? layer : "none"}`);
        } else {
          check(transparent(r.background), `${id} container ${r.background} expected transparent`);
          check(r.backgroundImage === (spec.mode === "hovered" ? layer : "none"),
            `${id} state layer ${r.backgroundImage} expected ${spec.mode === "hovered" ? layer : "none"}`);
          const outlineColor = spec.mode === "disabled" ? r.roles["on-surface@0.12"]
            : spec.mode === "error" ? r.roles.error
            : r.roles["outline-variant"];
          if (!r.notch) {
            check(false, `${id} outline notch missing`);
          } else {
            for (const [side, color] of r.notch.color.entries()) {
              expectColor(color, outlineColor, r.roles, `${id} outline ${["top", "right", "bottom", "left"][side]} colour`);
            }
            check(r.notch.width.every(v => v === "1px"), `${id} outline widths ${r.notch.width.join(" ")} expected 1px`);
          }
        }
        const labelColor = spec.mode === "disabled" ? r.roles["on-surface"]
          : spec.mode === "error" ? r.roles.error
          : r.roles["on-surface-variant"];
        const labelOpacity = spec.mode === "disabled" ? "0.38" : "1";
        expectColor(r.labelColor, labelColor, r.roles, `${id} label colour`);
        check(r.labelOpacity === labelOpacity, `${id} label opacity ${r.labelOpacity} expected ${labelOpacity}`);
        expectColor(r.inputColor, spec.mode === "disabled" ? r.roles["on-surface@0.38"] : r.roles["on-surface"], r.roles, `${id} input colour`);
        const disabledIcon = spec.mode === "disabled";
        expectColor(r.leadingColor, disabledIcon ? r.roles["on-surface"] : r.roles["on-surface-variant"], r.roles, `${id} leading icon colour`);
        check(r.leadingOpacity === (disabledIcon ? "0.38" : "1"), `${id} leading icon opacity ${r.leadingOpacity} expected ${disabledIcon ? "0.38" : "1"}`);
        const trailingColor = spec.mode === "disabled" ? r.roles["on-surface"]
          : spec.mode === "error" ? r.roles.error
          : r.roles["on-surface-variant"];
        expectColor(r.trailingColor, trailingColor, r.roles, `${id} trailing icon colour`);
        check(r.trailingOpacity === (disabledIcon ? "0.38" : "1"), `${id} trailing icon opacity ${r.trailingOpacity} expected ${disabledIcon ? "0.38" : "1"}`);
        const helperColor = spec.mode === "error" ? r.roles.error
          : spec.mode === "disabled" ? r.roles["on-surface"]
          : r.roles["on-surface-variant"];
        expectColor(r.helperColor, helperColor, r.roles, `${id} supporting text colour`);
        if (spec.mode === "disabled") {
          expectColor(r.supportingColor, r.roles["on-surface"], r.roles, `${id} supporting row colour`);
          check(r.supportingOpacity === "0.38", `${id} supporting row opacity ${r.supportingOpacity} expected 0.38`);
        } else {
          check(r.supportingOpacity === "1", `${id} supporting row opacity ${r.supportingOpacity} expected 1`);
        }
        if (process.env.TEXT_FIELD_COLOR_REPORT === "1") {
          report.push(`${engine} ${id}: container=${describe(r.background, r.roles)} layer=${r.backgroundImage === "none" ? "none" : r.backgroundImage} outline=${r.notch ? describe(r.notch.color[0]!, r.roles) + "/" + r.notch.width[0] : "n/a"} label=${describe(r.labelColor, r.roles)}@${r.labelOpacity} input=${describe(r.inputColor, r.roles)} icon=${describe(r.leadingColor, r.roles)}/${describe(r.trailingColor, r.roles)}@${r.leadingOpacity}/${r.trailingOpacity} support=${describe(r.helperColor, r.roles)}@${r.supportingOpacity}`);
        }
      }
    }
    if (report.length) console.log(report.join("\n"));
  } finally {
    await page.close();
  }
  return failures;
}

engines("chromium", "webkit");

test("text field expressive", async ({ launch, browserName }) => {
  const failures: string[] = [];
  if (browserName === "chromium") {
    const chromium = await launch({ viewport: { width: 800, height: 600 } });
    failures.push(...await run(chromium, "chromium"));
  } else {
    const wk = await launch() as Browser;
    failures.push(...await run(wk, "webkit"));
  }

  if (failures.length) console.error(failures.join("\n"));
  assert.deepEqual(failures, [], `${failures.length} text field Expressive assertions failed`);
});
