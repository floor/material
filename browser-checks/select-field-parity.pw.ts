// Verifies that createSelect's field draws the same computed values as
// createTextField of the same variant (filled, outlined, baseline) and state
// (rest, populated, hover, focus, disabled, error, error-hover, error-focus),
// including the 3.16 outlined compatibility opt-in, the painted populated
// label metrics, explicit hover/error-hover state-layer colour and opacity,
// and the open baseline select popup against createMenu.
//
// Material 3 (m3.material.io/sitemap.xml, read 2026-12-22) defines no select
// component page, so select is built on text-field and verified by parity
// against text-field rather than carrying its own spec-matrix file (#2056).
import assert from "node:assert/strict";
import type { SelectComponent, SelectConfig } from "../src/components/select/types";
import type { TextFieldComponent, TextFieldConfig } from "../src/components/text-field/types";
import { settle } from "../scripts/browser-settle";
import type { Engine } from "../scripts/conformance/measure";
import { createSpecHarness } from "./harness";
import { engines, test, type Page } from "./fixtures";

type Variant = "filled" | "outlined" | "baseline";
type State = "rest" | "populated" | "hover" | "focus" | "disabled" | "error" | "error-hover" | "error-focus";

type Fixture = Window & {
  mtrl: {
    createSelect: (config: SelectConfig) => SelectComponent;
    createTextField: (config: TextFieldConfig) => TextFieldComponent;
    createMenu: (config: Record<string, unknown>) => { element: HTMLElement; open: () => void; close: () => void; destroy: () => void };
  };
  paritySelect?: SelectComponent;
  parityTextField?: TextFieldComponent;
  parityMenu?: { element: HTMLElement; open: () => void; close: () => void; destroy: () => void };
};

interface FieldSnapshot {
  input: {
    backgroundColor: string;
    backgroundImage: string;
    borderTopLeftRadius: string;
    borderTopRightRadius: string;
    borderBottomRightRadius: string;
    borderBottomLeftRadius: string;
    borderBottomWidth: string;
    borderBottomColor: string;
    paddingLeft: string;
    paddingRight: string;
    color: string;
    fontSize: string;
    fontWeight: string;
    lineHeight: string;
    letterSpacing: string;
    fontFamily: string;
    height: number;
  };
  indicator: {
    content: string;
    height: string;
    opacity: string;
    backgroundColor: string;
  };
  outline: {
    leadingDisplay: string | null;
    trailingDisplay: string | null;
    leadingBorderTopWidth: string | null;
    leadingBorderTopColor: string | null;
    leadingRadius: string | null;
    notchBorderTopWidth: string | null;
    notchBorderTopColor: string | null;
    notchRadius: string | null;
    trailingBorderTopWidth: string | null;
    trailingBorderTopColor: string | null;
  };
  label: {
    color: string;
    opacity: string;
    fontSize: string;
    fontWeight: string;
    lineHeight: string;
    letterSpacing: string;
    fontFamily: string;
    transformScale: number;
    paintedFontSize: number;
    paintedLineHeight: number;
    paintedLetterSpacing: number;
  };
  supporting: {
    color: string;
    opacity: string;
    fontSize: string;
    fontWeight: string;
    lineHeight: string;
    letterSpacing: string;
    fontFamily: string;
  };
  trailing: {
    color: string;
    opacity: string;
    width: number;
    height: number;
  };
}

type RoleColors = {
  primary: string;
  onSurface: string;
  onSurfaceVariant: string;
  outline: string;
  onError: string;
  onErrorContainer: string;
  surfaceContainerHighest: string;
};

const TRAILING_ICON = '<svg viewBox="0 0 24 24"><path fill="currentColor" d="M7 10l5 5 5-5z"/></svg>';

async function mountPair(page: Page, variant: Variant, state: State, compat = false) {
  await page.mouse.move(0, 0);
  await page.evaluate(({ variant, state, icon, compat }) => {
    const fixture = window as unknown as Fixture;
    fixture.paritySelect?.destroy();
    fixture.parityTextField?.destroy();
    const mount = document.querySelector("#mount")!;
    mount.innerHTML = '<div id="tf-host" style="width:280px;margin-bottom:24px"></div><div id="sel-host" style="width:280px"></div>';
    if (compat) {
      document.querySelector("#tf-host")!.setAttribute("data-material-compat", "3.16");
      document.querySelector("#sel-host")!.setAttribute("data-material-compat", "3.16");
    }

    const populated = state === "populated";
    const disabled = state === "disabled";
    const error = state === "error" || state === "error-hover" || state === "error-focus";

    const textField = fixture.mtrl.createTextField({
      variant,
      label: "Country",
      supportingText: "Choose one option",
      trailingIcon: icon,
      value: populated ? "France" : "",
      disabled,
      error,
    });
    const select = fixture.mtrl.createSelect({
      variant,
      label: "Country",
      supportingText: "Choose one option",
      options: [
        { id: "fr", text: "France" },
        { id: "jp", text: "Japan" },
      ],
      value: populated ? "fr" : undefined,
      disabled,
      error,
    });
    fixture.parityTextField = textField;
    fixture.paritySelect = select;
    document.querySelector("#tf-host")!.append(textField.element);
    document.querySelector("#sel-host")!.append(select.element);
  }, { variant, state, icon: TRAILING_ICON, compat });
}

async function readSnapshot(page: Page, hostSelector: string): Promise<FieldSnapshot> {
  return page.locator(hostSelector).evaluate((host) => {
    const field = host.querySelector<HTMLElement>(".mtrl-text-field__field")!;
    const input = host.querySelector<HTMLElement>(".mtrl-text-field__input")!;
    const label = host.querySelector<HTMLElement>(".mtrl-text-field__label")!;
    const supporting = host.querySelector<HTMLElement>(".mtrl-text-field__supporting")!;
    const trailing = host.querySelector<HTMLElement>(".mtrl-text-field__trailing-icon")!;
    const leading = host.querySelector<HTMLElement>(".mtrl-text-field__outline-leading");
    const notch = host.querySelector<HTMLElement>(".mtrl-text-field__outline-notch");
    const outlineTrailing = host.querySelector<HTMLElement>(".mtrl-text-field__outline-trailing");

    const inputStyle = getComputedStyle(input);
    const indicatorStyle = getComputedStyle(field, "::before");
    const labelStyle = getComputedStyle(label);
    const supportingStyle = getComputedStyle(supporting);
    const trailingStyle = getComputedStyle(trailing);
    const leadingStyle = leading ? getComputedStyle(leading) : null;
    const trailingOutlineStyle = outlineTrailing ? getComputedStyle(outlineTrailing) : null;
    const notchStyle = notch ? getComputedStyle(notch) : null;

    const labelMatrix = new DOMMatrixReadOnly(labelStyle.transform);
    const labelScale = Math.hypot(labelMatrix.a, labelMatrix.b);
    if (!Number.isFinite(labelScale) || labelScale <= 0) throw new Error("Label transform scale is not measurable");
    const labelTracking = labelStyle.letterSpacing === "normal" ? 0 : Number.parseFloat(labelStyle.letterSpacing);
    const painted = (value: string): number => Math.round(Number.parseFloat(value) * labelScale * 1000) / 1000;

    return {
      input: {
        backgroundColor: inputStyle.backgroundColor,
        backgroundImage: inputStyle.backgroundImage,
        borderTopLeftRadius: inputStyle.borderTopLeftRadius,
        borderTopRightRadius: inputStyle.borderTopRightRadius,
        borderBottomRightRadius: inputStyle.borderBottomRightRadius,
        borderBottomLeftRadius: inputStyle.borderBottomLeftRadius,
        borderBottomWidth: inputStyle.borderBottomWidth,
        borderBottomColor: inputStyle.borderBottomColor,
        paddingLeft: inputStyle.paddingLeft,
        paddingRight: inputStyle.paddingRight,
        color: inputStyle.color,
        fontSize: inputStyle.fontSize,
        fontWeight: inputStyle.fontWeight,
        lineHeight: inputStyle.lineHeight,
        letterSpacing: inputStyle.letterSpacing,
        fontFamily: inputStyle.fontFamily,
        height: Math.round(input.getBoundingClientRect().height),
      },
      indicator: {
        content: indicatorStyle.content,
        height: indicatorStyle.height,
        opacity: indicatorStyle.opacity,
        backgroundColor: indicatorStyle.backgroundColor,
      },
      outline: {
        leadingDisplay: leading ? leadingStyle!.display : null,
        trailingDisplay: outlineTrailing ? trailingOutlineStyle!.display : null,
        leadingBorderTopWidth: leadingStyle?.borderTopWidth ?? null,
        leadingBorderTopColor: leadingStyle?.borderTopColor ?? null,
        leadingRadius: leadingStyle?.borderTopLeftRadius ?? null,
        notchBorderTopWidth: notchStyle?.borderTopWidth ?? null,
        notchBorderTopColor: notchStyle?.borderTopColor ?? null,
        notchRadius: notchStyle?.borderTopLeftRadius ?? null,
        trailingBorderTopWidth: trailingOutlineStyle?.borderTopWidth ?? null,
        trailingBorderTopColor: trailingOutlineStyle?.borderTopColor ?? null,
      },
      label: {
        color: labelStyle.color,
        opacity: labelStyle.opacity,
        fontSize: labelStyle.fontSize,
        fontWeight: labelStyle.fontWeight,
        lineHeight: labelStyle.lineHeight,
        letterSpacing: labelStyle.letterSpacing,
        fontFamily: labelStyle.fontFamily,
        transformScale: Math.round(labelScale * 1000) / 1000,
        paintedFontSize: painted(labelStyle.fontSize),
        paintedLineHeight: painted(labelStyle.lineHeight),
        paintedLetterSpacing: Math.round(labelTracking * labelScale * 1000) / 1000,
      },
      supporting: {
        color: supportingStyle.color,
        opacity: supportingStyle.opacity,
        fontSize: supportingStyle.fontSize,
        fontWeight: supportingStyle.fontWeight,
        lineHeight: supportingStyle.lineHeight,
        letterSpacing: supportingStyle.letterSpacing,
        fontFamily: supportingStyle.fontFamily,
      },
      trailing: {
        color: trailingStyle.color,
        opacity: trailingStyle.opacity,
        width: Math.round((trailing.querySelector("svg") ?? trailing).getBoundingClientRect().width),
        height: Math.round((trailing.querySelector("svg") ?? trailing).getBoundingClientRect().height),
      },
    };
  });
}

async function readRoleColors(page: Page): Promise<RoleColors> {
  return page.evaluate(() => {
    const role = (name: string): string => {
      const probe = document.createElement("i");
      probe.style.color = `var(--mtrl-sys-color-${name})`;
      document.body.append(probe);
      const color = getComputedStyle(probe).color;
      probe.remove();
      return color;
    };
    return {
      primary: role("primary"),
      onSurface: role("on-surface"),
      onSurfaceVariant: role("on-surface-variant"),
      outline: role("outline"),
      onError: role("on-error"),
      onErrorContainer: role("on-error-container"),
      surfaceContainerHighest: role("surface-container-highest"),
    };
  });
}

async function expectedLayerImage(page: Page, role: string, opacity: number): Promise<string> {
  return page.evaluate(({ role, opacity }) => {
    const stop = `color-mix(in srgb, var(--mtrl-sys-color-${role}) ${Number((opacity * 100).toFixed(4))}%, transparent)`;
    const probe = document.createElement("i");
    probe.style.backgroundImage = `linear-gradient(${stop}, ${stop})`;
    document.body.append(probe);
    const image = getComputedStyle(probe).backgroundImage;
    probe.remove();
    return image;
  }, { role, opacity });
}

async function enterState(page: Page, hostSelector: string, state: State) {
  await page.mouse.move(0, 0);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur?.());
  if (state === "hover" || state === "error-hover") {
    await page.locator(`${hostSelector} .mtrl-text-field__field`).hover();
  } else if (state === "focus" || state === "error-focus") {
    await page.locator(`${hostSelector} .mtrl-text-field__input`).focus();
  }
  await settle(page, { target: hostSelector });
}

export function diffSnapshots(
  label: string,
  variant: Variant,
  state: State,
  tf: FieldSnapshot,
  sel: FieldSnapshot,
): string[] {
  const diffs: string[] = [];
  for (const group of ["input", "indicator", "outline", "label", "supporting", "trailing"] as const) {
    const tfGroup = tf[group] as Record<string, unknown>;
    const selGroup = sel[group] as Record<string, unknown>;
    for (const key of Object.keys(tfGroup)) {
      // Two documented baseline-only select colour overrides in _select.scss:
      // 1) baseline hover label uses on-surface (#1042)
      // 2) baseline focus trailing icon uses primary (#1047)
      if (variant === "baseline" && state === "hover" && group === "label" && key === "color") continue;
      if (variant === "baseline" && state === "focus" && group === "trailing" && key === "color") continue;
      if (selGroup[key] !== tfGroup[key]) {
        diffs.push(`${label} ${group}.${key}: select=${JSON.stringify(selGroup[key])} vs text-field=${JSON.stringify(tfGroup[key])}`);
      }
    }
  }
  return diffs;
}

const variants: readonly Variant[] = ["filled", "outlined", "baseline"];
const states: readonly State[] = ["rest", "populated", "hover", "focus", "disabled", "error", "error-hover", "error-focus"];

engines("chromium", "firefox", "webkit");

test("select field draws the same values as text-field across filled, outlined, and baseline variants", async ({ launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const harness = await createSpecHarness({ component: "select", packageEntry: true, engine }, await launchBrowser());
  const failures: string[] = [];
  try {
    const { page } = harness;
    await page.emulateMedia({ reducedMotion: "reduce" });
    const roles = await readRoleColors(page);
    const hoverLayer = await expectedLayerImage(page, "on-surface", 0.08);
    for (const variant of variants) {
      for (const state of states) {
        await mountPair(page, variant, state);
        await enterState(page, "#tf-host", state);
        const tf = await readSnapshot(page, "#tf-host");
        await enterState(page, "#sel-host", state);
        const sel = await readSnapshot(page, "#sel-host");
        failures.push(...diffSnapshots(`${engine}/${variant}/${state}`, variant, state, tf, sel));
        if ((variant === "filled" || variant === "outlined") && state === "hover" && sel.input.backgroundImage !== hoverLayer) {
          failures.push(`${engine}/${variant}/hover state-layer backgroundImage=${JSON.stringify(sel.input.backgroundImage)} expected ${JSON.stringify(hoverLayer)}`);
        }
        if (variant === "baseline" && state === "focus" && sel.trailing.color !== roles.primary) {
          failures.push(`${engine}/baseline/focus baseline focus trailing.color=${sel.trailing.color} expected ${roles.primary}`);
        }
        if (variant === "baseline" && state === "hover" && sel.label.color !== roles.onSurface) {
          failures.push(`${engine}/baseline/hover baseline hover label.color=${sel.label.color} expected ${roles.onSurface}`);
        }
      }
    }
  } finally {
    await harness.close();
  }
  assert.equal(failures.length, 0, failures.join("\n"));
  console.log(`Select field parity passed in ${engine} (${variants.length * states.length} variant/state pairs).`);
});

test("select field matches text-field across filled and outlined 3.16 compatibility", async ({ launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const harness = await createSpecHarness({ component: "select", packageEntry: true, engine }, await launchBrowser());
  const failures: string[] = [];
  try {
    const { page } = harness;
    await page.emulateMedia({ reducedMotion: "reduce" });
    const compat = await Bun.file("dist/compat/3.16.css").text();
    await page.addStyleTag({ content: compat });
    const roles = await readRoleColors(page);
    const onSurfaceLayer = await expectedLayerImage(page, "on-surface", 0.08);
    for (const variant of ["filled", "outlined"] as const) {
      for (const state of ["rest", "populated", "hover", "focus", "error-hover"] as const) {
        await mountPair(page, variant, state, true);
        await enterState(page, "#tf-host", state);
        const tf = await readSnapshot(page, "#tf-host");
        await enterState(page, "#sel-host", state);
        const sel = await readSnapshot(page, "#sel-host");
        const label = `${engine}/${variant}-3.16/${state}`;
        failures.push(...diffSnapshots(label, variant, state, tf, sel));
        if (variant === "filled" && state === "error-hover" && sel.input.backgroundImage !== onSurfaceLayer) {
          failures.push(`${label} error-hover state-layer backgroundImage=${JSON.stringify(sel.input.backgroundImage)} expected ${JSON.stringify(onSurfaceLayer)}`);
        }
        if (state === "rest" && sel.supporting.lineHeight !== "16px") {
          failures.push(`${label} 3.16 supporting lineHeight=${sel.supporting.lineHeight} expected 16px`);
        }
        if (state === "populated") {
          const paintedOk = sel.label.transformScale === 0.75
            && Math.abs(sel.label.paintedFontSize - 12) <= 0.01
            && Math.abs(sel.label.paintedLineHeight - 16) <= 0.01;
          if (!paintedOk) {
            failures.push(`${label} 3.16 populated painted label scale=${sel.label.transformScale} size=${sel.label.paintedFontSize} lineHeight=${sel.label.paintedLineHeight} expected 0.75/12/16`);
          }
        }
        if (variant === "outlined") {
          if (state === "rest") {
            if (sel.outline.leadingBorderTopColor !== roles.outline) failures.push(`${label} 3.16 outline=${sel.outline.leadingBorderTopColor} expected ${roles.outline}`);
            if (sel.outline.leadingRadius !== "4px") failures.push(`${label} 3.16 outline corner=${sel.outline.leadingRadius} expected 4px`);
          }
          if (state === "hover") {
            if (sel.outline.leadingBorderTopColor !== roles.onSurface) failures.push(`${label} 3.16 hover outline=${sel.outline.leadingBorderTopColor} expected ${roles.onSurface}`);
            if (sel.label.color !== roles.onSurface) failures.push(`${label} 3.16 hover label=${sel.label.color} expected ${roles.onSurface}`);
          }
          if (state === "focus") {
            if (sel.outline.leadingBorderTopWidth !== "3px") failures.push(`${label} 3.16 focus outline width=${sel.outline.leadingBorderTopWidth} expected 3px`);
            if (sel.outline.leadingBorderTopColor !== roles.primary) failures.push(`${label} 3.16 focus outline=${sel.outline.leadingBorderTopColor} expected ${roles.primary}`);
            if (sel.label.color !== roles.primary) failures.push(`${label} 3.16 focus label=${sel.label.color} expected ${roles.primary}`);
          }
          if (state !== "error-hover" && state !== "populated") {
            const supportOk = sel.supporting.fontSize === "12px"
              && sel.supporting.lineHeight === "16px"
              && sel.supporting.fontWeight === "400"
              && sel.supporting.letterSpacing === "0.4px";
            if (!supportOk) {
              failures.push(`${label} 3.16 supporting size=${sel.supporting.fontSize} lineHeight=${sel.supporting.lineHeight} weight=${sel.supporting.fontWeight} tracking=${sel.supporting.letterSpacing} expected 12px/16px/400/0.4px`);
            }
          }
        }
      }
    }
  } finally {
    await harness.close();
  }
  assert.equal(failures.length, 0, failures.join("\n"));
  console.log(`Select 3.16 compatibility parity passed in ${engine}.`);
});

test("select baseline popup matches menu tokens across filled and outlined variants", async ({ launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const harness = await createSpecHarness({ component: "select", packageEntry: true, engine }, await launchBrowser());
  const failures: string[] = [];
  try {
    const { page } = harness;
    await page.emulateMedia({ reducedMotion: "reduce" });
    const readOpenMenu = () => page.evaluate(() => {
      const menuEl = document.querySelector<HTMLElement>(".mtrl-menu--visible")!;
      const ms = getComputedStyle(menuEl);
      const items = Array.from(menuEl.querySelectorAll<HTMLElement>(":scope > .mtrl-menu__list > .mtrl-menu__item"));
      const divider = menuEl.querySelector<HTMLElement>(".mtrl-menu__divider")!;
      const normal = items[1]!;
      const selected = items[0]!;
      const label = normal.querySelector<HTMLElement>(".mtrl-menu__item-text")!;
      const leadIcon = normal.querySelector<HTMLElement>(".mtrl-menu__item-icon")!;
      const subAfter = getComputedStyle(normal, "::after");
      const ls = getComputedStyle(label);
      const ds = getComputedStyle(divider);
      const liRect = leadIcon.getBoundingClientRect();
      const probe = document.createElement("div");
      probe.style.backgroundColor = "var(--mtrl-sys-color-surface-container-highest)";
      document.body.append(probe);
      const surfaceContainerHighest = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return {
        snapshot: {
          containerBg: ms.backgroundColor,
          containerRadius: ms.borderTopLeftRadius,
          containerShadow: ms.boxShadow,
          dividerBg: ds.backgroundColor,
          dividerHeight: ds.height,
          itemHeight: Math.round(normal.getBoundingClientRect().height),
          selectedBg: getComputedStyle(selected).backgroundColor,
          labelColor: ls.color,
          labelFont: ls.fontFamily,
          labelSize: ls.fontSize,
          labelWeight: ls.fontWeight,
          labelLineHeight: ls.lineHeight,
          labelTracking: ls.letterSpacing,
          leadIconColor: getComputedStyle(leadIcon).color,
          leadIconWidth: Math.round(liRect.width),
          leadIconHeight: Math.round(liRect.height),
          subArrowColor: subAfter.backgroundColor,
          subArrowWidth: subAfter.width,
          subArrowHeight: subAfter.height,
        },
        surfaceContainerHighest,
      };
    });

    for (const variant of ["filled", "outlined"] as const) {
      await page.evaluate(({ variant, icon }) => {
        const fixture = window as unknown as Fixture;
        fixture.paritySelect?.destroy();
        fixture.parityMenu?.destroy();
        const mount = document.querySelector("#mount")!;
        mount.innerHTML = '<div id="sel-host" style="width:280px"></div>';
        const select = fixture.mtrl.createSelect({
          variant,
          popupSurface: "baseline",
          label: "Country",
          value: "fr",
          options: [
            { id: "fr", text: "France", icon },
            { type: "divider" } as unknown as NonNullable<SelectConfig["options"]>[number],
            { id: "jp", text: "Japan", icon, hasSubmenu: true, submenu: [{ id: "tyo", text: "Tokyo" }] },
          ],
        });
        fixture.paritySelect = select;
        document.querySelector("#sel-host")!.append(select.element);
        select.open();
      }, { variant, icon: TRAILING_ICON });

      await page.waitForSelector(".mtrl-select__menu.mtrl-menu--visible");
      await settle(page, { target: ".mtrl-select__menu" });
      const selRead = await readOpenMenu();

      await page.evaluate(({ icon }) => {
        const fixture = window as unknown as Fixture;
        fixture.paritySelect?.destroy();
        fixture.parityMenu?.destroy();
        const mount = document.querySelector("#mount")!;
        mount.innerHTML = '<div id="menu-host" style="position:relative;width:280px"><button id="menu-opener" type="button">Open</button></div>';
        const opener = document.querySelector<HTMLElement>("#menu-opener")!;
        const menu = fixture.mtrl.createMenu({
          opener,
          variant: "baseline",
          items: [
            { id: "fr", text: "France", icon },
            { type: "divider" },
            { id: "jp", text: "Japan", icon, hasSubmenu: true, submenu: [{ id: "tyo", text: "Tokyo" }] },
          ],
        });
        fixture.parityMenu = menu;
        menu.open();
      }, { icon: TRAILING_ICON });

      await page.waitForSelector(".mtrl-menu--visible");
      await settle(page, { target: ".mtrl-menu--visible" });
      const refRead = await readOpenMenu();

      for (const [key, refVal] of Object.entries(refRead.snapshot)) {
        if (key === "selectedBg") continue;
        const selVal = (selRead.snapshot as Record<string, unknown>)[key];
        if (selVal !== refVal) {
          failures.push(`${engine}/${variant}/menu ${key}: select=${JSON.stringify(selVal)} vs menu=${JSON.stringify(refVal)}`);
        }
      }
      if (selRead.snapshot.selectedBg !== selRead.surfaceContainerHighest) {
        failures.push(`${engine}/${variant}/menu selectedBg=${JSON.stringify(selRead.snapshot.selectedBg)} vs surface-container-highest=${JSON.stringify(selRead.surfaceContainerHighest)}`);
      }
    }
  } finally {
    await harness.close();
  }
  assert.equal(failures.length, 0, failures.join("\n"));
  console.log(`Select baseline popup parity passed in ${engine}.`);
});

test("catches a select-only supporting-text difference against text-field", async ({ launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const harness = await createSpecHarness({ component: "select", packageEntry: true, engine }, await launchBrowser());
  try {
    const { page } = harness;
    await page.emulateMedia({ reducedMotion: "reduce" });
    await mountPair(page, "filled", "rest");
    await page.addStyleTag({
      content: ".mtrl-select .mtrl-text-field__supporting { font-size: 13px !important; font-weight: 700 !important; }",
    });
    await settle(page, { target: "#sel-host" });
    const tf = await readSnapshot(page, "#tf-host");
    const sel = await readSnapshot(page, "#sel-host");
    const diffs = diffSnapshots(`${engine}/filled/rest`, "filled", "rest", tf, sel);
    assert.ok(diffs.some((d) => d.includes("supporting.fontSize")), `expected supporting.fontSize diff, got: ${diffs.join("; ")}`);
    assert.ok(diffs.some((d) => d.includes("supporting.fontWeight")), `expected supporting.fontWeight diff, got: ${diffs.join("; ")}`);
  } finally {
    await harness.close();
  }
});
