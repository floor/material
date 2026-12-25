// Converted from scripts/check-select-conformance.ts
import assert from "node:assert/strict";
import type { SelectComponent, SelectConfig } from "../src/components/select/types";
import { settle } from "../scripts/browser-settle";
import type { Engine } from "../scripts/conformance/measure";
import { createSpecHarness } from "./harness";
import { engines, test, type Page } from "./fixtures";

type Config = Pick<SelectConfig, "variant" | "layer" | "error" | "popupSurface" | "menu">;
type Fixture = Window & { mtrl: { createSelect: (config: SelectConfig) => SelectComponent }; measuredSelect?: SelectComponent };
type EvalConfig = { variant?: string; layer?: "top"; error?: boolean; popupSurface?: "baseline" | "expressive"; menu?: { variant?: "vertical" | "baseline" | "horizontal" } };

async function mount(page: Page, options: Config) {
  await page.mouse.move(0, 0);
  await page.evaluate((config: EvalConfig) => {
    const fixture = window as unknown as Fixture;
    fixture.measuredSelect?.destroy();
    const select = fixture.mtrl.createSelect({
      label: "Fruit",
      options: [{ id: "apple", text: "Apple" }, { id: "pear", text: "Pear" }],
      ...config,
    } as SelectConfig);
    fixture.measuredSelect = select;
    document.querySelector("#mount")!.replaceChildren(select.element);
  }, options as EvalConfig);
}

async function readColour(page: Page, selector: string, role: string) {
  return page.locator(selector).evaluate((element, role) => {
    const reference = document.createElement("span");
    reference.style.color = `var(--mtrl-sys-color-${role})`;
    document.body.append(reference);
    const expected = getComputedStyle(reference).color;
    reference.remove();
    return { actual: getComputedStyle(element).color, expected };
  }, role);
}

async function readField(page: Page) {
  return page.evaluate(() => {
    const root = (window as unknown as Fixture).measuredSelect!.element;
    const input = root.querySelector<HTMLElement>(".mtrl-text-field__input")!;
    const field = root.querySelector<HTMLElement>(".mtrl-text-field__field")!;
    const label = root.querySelector<HTMLElement>(".mtrl-text-field__label")!;
    const leading = root.querySelector<HTMLElement>(".mtrl-text-field__outline-leading");
    const notch = root.querySelector<HTMLElement>(".mtrl-text-field__outline-notch");
    const trailing = root.querySelector<HTMLElement>(".mtrl-text-field__outline-trailing");
    const role = (name: string): string => {
      const probe = document.createElement("span");
      probe.style.color = `var(--mtrl-sys-color-${name})`;
      document.body.append(probe);
      const value = getComputedStyle(probe).color;
      probe.remove();
      return value;
    };
    const inputStyle = getComputedStyle(input);
    const indicator = getComputedStyle(field, "::before");
    const labelStyle = getComputedStyle(label);
    const notchStyle = notch ? getComputedStyle(notch) : null;
    return {
      roles: {
        "surface-container": role("surface-container"),
        "surface-container-highest": role("surface-container-highest"),
        outline: role("outline"),
        "outline-variant": role("outline-variant"),
        "on-surface-variant": role("on-surface-variant"),
        primary: role("primary"),
        error: role("error"),
      },
      radius: [
        inputStyle.borderTopLeftRadius,
        inputStyle.borderTopRightRadius,
        inputStyle.borderBottomRightRadius,
        inputStyle.borderBottomLeftRadius,
      ],
      inputBackground: inputStyle.backgroundColor,
      inputBackgroundImage: inputStyle.backgroundImage,
      borderBottom: [inputStyle.borderBottomWidth, inputStyle.borderBottomColor],
      paddingLeft: inputStyle.paddingLeft,
      indicator: {
        content: indicator.content,
        height: indicator.height,
        opacity: indicator.opacity,
        color: indicator.backgroundColor,
      },
      outlineSegments: [
        leading ? getComputedStyle(leading).display : null,
        trailing ? getComputedStyle(trailing).display : null,
      ],
      notch: {
        radius: notchStyle?.borderTopLeftRadius ?? null,
        width: notchStyle?.borderTopWidth ?? null,
        color: notchStyle?.borderTopColor ?? null,
      },
      labelColor: labelStyle.color,
      labelOpacity: labelStyle.opacity,
    };
  });
}

async function readPopup(page: Page) {
  const menu = page.locator(".mtrl-select__menu").first();
  return menu.evaluate(element => {
    const role = (name: string): string => {
      const probe = document.createElement("span");
      probe.style.color = `var(--mtrl-sys-color-${name})`;
      document.body.append(probe);
      const value = getComputedStyle(probe).color;
      probe.remove();
      return value;
    };
    const style = getComputedStyle(element);
    return {
      background: style.backgroundColor,
      radius: style.borderTopLeftRadius,
      vertical: element.classList.contains("mtrl-menu--vertical"),
      surfaceContainer: role("surface-container"),
      surfaceContainerLow: role("surface-container-low"),
    };
  });
}

engines("chromium");

test("select conformance", async ({ launchBrowser, browserName }) => {
  const engine: Engine = browserName as Engine;
  const failures: string[] = [];
  const harness = await createSpecHarness({ component: "select", engine }, await launchBrowser());
  const { page } = harness;
  page.setDefaultTimeout(6500);
  try {
    await page.emulateMedia({ reducedMotion: "reduce" });
    for (const theme of ["light", "dark"] as const) {
      await page.evaluate(mode => document.documentElement.setAttribute("data-theme-mode", mode), theme);
      const compare = (state: string, actual: number | string | boolean, expected: number | string | boolean) => {
        if (actual !== expected) failures.push(`${engine} ${theme} ${state} measured ${actual}, expected ${expected}`);
      };
      for (const variant of ["filled", "outlined", "baseline"] as const) {
        for (const layer of ["inline", "top"] as const) {
          await mount(page, { variant, layer: layer === "top" ? "top" : undefined });
          await page.evaluate(() => (window as unknown as Fixture).measuredSelect!.open("keyboard"));
          const menu = page.locator(".mtrl-select__menu");
          await menu.waitFor({ state: "visible" });
          await settle(page, { target: ".mtrl-select__menu" });
          const height = await menu.locator("[role='option']").first().evaluate(item => item.getBoundingClientRect().height);
          compare(`${variant} ${layer} option height`, height, 48);
        }
        for (const error of [false, true]) {
          await mount(page, { variant, error });
          await page.locator("input").focus();
          await settle(page, { target: ".mtrl-select" });
          // The baseline select's focused arrow is Primary (#1047); filled and
          // outlined follow the Expressive text field's OnSurfaceVariant.
          const role = error ? "error" : variant === "baseline" ? "primary" : "on-surface-variant";
          const colour = await readColour(page, ".mtrl-text-field__trailing-icon svg", role);
          compare(`${variant} ${error ? "error focus" : "focus"} arrow`, colour.actual, colour.expected);
        }
      }
      await mount(page, { variant: "outlined" });
      await page.locator(".mtrl-text-field__field").hover();
      await settle(page, { target: ".mtrl-select" });
      const label = await readColour(page, ".mtrl-text-field__label", "on-surface-variant");
      compare("outlined hover label", label.actual, label.expected);

      // The three field variants render exactly as TextField's own variants:
      // filled (Expressive filled), outlined (Expressive outlined), baseline
      // (baseline filled).
      await mount(page, { variant: "filled" });
      await settle(page, { target: ".mtrl-select" });
      let field = await readField(page);
      compare("filled corners", field.radius.join(" "), "16px 16px 16px 16px");
      compare("filled container", field.inputBackground, field.roles["surface-container"]);
      compare("filled active indicator border", field.borderBottom[0], "0px");
      compare("filled active indicator height", field.indicator.height, "0px");
      compare("filled padding", field.paddingLeft, "16px");
      compare("filled hover layer at rest", field.inputBackgroundImage, "none");

      await mount(page, { variant: "outlined" });
      await settle(page, { target: ".mtrl-select" });
      field = await readField(page);
      compare("outlined container", field.inputBackground, "rgba(0, 0, 0, 0)");
      compare("outlined outline segments", field.outlineSegments.join(" "), "none none");
      compare("outlined ring corners", field.notch.radius ?? "missing", "16px");
      compare("outlined ring width", field.notch.width ?? "missing", "1px");
      compare("outlined ring colour", field.notch.color ?? "missing", field.roles["outline-variant"]);
      compare("outlined indicator content", field.indicator.content, "none");
      compare("outlined padding", field.paddingLeft, "16px");
      await page.locator(".mtrl-text-field__field").hover();
      await settle(page, { target: ".mtrl-select" });
      field = await readField(page);
      compare("outlined hover layer", field.inputBackgroundImage.includes("0.08") && field.inputBackgroundImage.includes("linear-gradient") ? "layer" : field.inputBackgroundImage, "layer");

      await mount(page, { variant: "baseline" });
      await settle(page, { target: ".mtrl-select" });
      field = await readField(page);
      compare("baseline corners", field.radius.join(" "), "4px 4px 0px 0px");
      compare("baseline container", field.inputBackground, field.roles["surface-container-highest"]);
      compare("baseline active indicator", field.borderBottom.join(" "), `1px ${field.roles["on-surface-variant"]}`);
      compare("baseline indicator height", field.indicator.height, "2px");
      compare("baseline padding", field.paddingLeft, "12px");
      await page.locator("input").focus();
      await settle(page, { target: ".mtrl-select" });
      field = await readField(page);
      compare("baseline focus indicator", `${field.indicator.opacity} ${field.indicator.color}`, `1 ${field.roles.primary}`);
      compare("baseline focus label", field.labelColor, field.roles.primary);

      // The popup follows the field: baseline defaults to the baseline menu;
      // filled and outlined default to the expressive menu. Explicit
      // popupSurface and menu.variant win over the default.
      const popupCases: Array<{ name: string; config: Config; surface: "expressive" | "baseline" }> = [
        { name: "filled default popup", config: { variant: "filled" }, surface: "expressive" },
        { name: "outlined default popup", config: { variant: "outlined" }, surface: "expressive" },
        { name: "baseline default popup", config: { variant: "baseline" }, surface: "baseline" },
        { name: "baseline popupSurface expressive", config: { variant: "baseline", popupSurface: "expressive" }, surface: "expressive" },
        { name: "filled popupSurface baseline", config: { variant: "filled", popupSurface: "baseline" }, surface: "baseline" },
        { name: "baseline menu.variant vertical", config: { variant: "baseline", menu: { variant: "vertical" } }, surface: "expressive" },
        { name: "filled menu.variant baseline", config: { variant: "filled", menu: { variant: "baseline" } }, surface: "baseline" },
      ];
      for (const popupCase of popupCases) {
        await mount(page, popupCase.config);
        await page.evaluate(() => (window as unknown as Fixture).measuredSelect!.open("keyboard"));
        await page.locator(".mtrl-select__menu").first().waitFor({ state: "visible" });
        await settle(page, { target: ".mtrl-select__menu" });
        const popup = await readPopup(page);
        if (popupCase.surface === "baseline") {
          compare(`${popupCase.name} background`, popup.background, popup.surfaceContainer);
          compare(`${popupCase.name} radius`, popup.radius, "4px");
          compare(`${popupCase.name} vertical`, popup.vertical, false);
        } else {
          compare(`${popupCase.name} background`, popup.background, popup.surfaceContainerLow);
          compare(`${popupCase.name} radius`, popup.radius, "16px");
          compare(`${popupCase.name} vertical`, popup.vertical, true);
        }
      }
    }
  } finally {
    await harness.close();
  }
  assert.equal(failures.length, 0, failures.join("\n"));
  console.log(`Select conformance passed in ${engine}.`);
});
