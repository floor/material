/**
 * The text field's label rules, rendered from the packed CSS.
 *
 * The label comes before the input in the DOM, so every `__input… ~ __label`
 * rule matched nothing: the label floated only through the script's --empty
 * and --focused classes. These cases change the input's state without them —
 * a value set on the input directly, an input disabled directly — and measure
 * the label the page renders.
 */
import assert from "node:assert/strict";
import type { Page } from "playwright";
import type createTextField from "../src/components/text-field";
import { settle } from "./browser-settle";

type FieldWindow = Window & {
  inputs: { createTextField: typeof createTextField };
  fields: { destroy: () => void }[];
};

export async function checkTextField(page: Page): Promise<void> {
  const measured = await page.evaluate(() => {
    const state = window as unknown as FieldWindow;
    const { createTextField } = state.inputs;
    const make = (variant: "filled" | "outlined") => {
      const field = createTextField({ label: "Name", variant });
      field.element.style.width = "280px";
      document.body.append(field.element);
      return field;
    };
    const filled = make("filled");
    const outlined = make("outlined");
    const disabled = make("filled");
    state.fields = [filled, outlined, disabled];
    const label = (field: { element: HTMLElement }) => field.element.querySelector("label") as HTMLElement;
    const rest = { filled: label(filled).getBoundingClientRect().top, outlined: label(outlined).getBoundingClientRect().top };
    // A value the script never saw: no input event, so --empty stays.
    filled.input.value = "Ada";
    outlined.input.value = "Ada";
    disabled.input.disabled = true;
    const top = (field: { element: HTMLElement }) => label(field).getBoundingClientRect().top - field.element.getBoundingClientRect().top;
    return {
      stillEmpty: filled.element.classList.contains("mtrl-text-field--empty") && outlined.element.classList.contains("mtrl-text-field--empty"),
      filledRose: rest.filled - label(filled).getBoundingClientRect().top,
      filledTop: top(filled),
      outlinedRose: rest.outlined - label(outlined).getBoundingClientRect().top,
      outlinedTop: top(outlined),
      outlinedOpacity: getComputedStyle(label(outlined)).opacity,
      disabledOpacity: getComputedStyle(label(disabled)).opacity,
      restingOpacity: getComputedStyle(label(filled)).opacity,
    };
  });
  assert.equal(measured.stillEmpty, true, "the case needs a value the script did not see");
  // Floated: both Expressive variants float the label inside the container's top.
  assert.ok(Math.abs(measured.filledRose - 8) <= 0.5, `filled label should rise 8px, rose ${measured.filledRose}px`);
  assert.ok(Math.abs(measured.filledTop - 8) <= 0.5, `filled floated label top ${measured.filledTop}px`);
  assert.ok(Math.abs(measured.outlinedRose - 8) <= 0.5, `outlined label should rise 8px, rose ${measured.outlinedRose}px`);
  assert.ok(Math.abs(measured.outlinedTop - 8) <= 0.5, `outlined floated label sits inside the top, top ${measured.outlinedTop}px`);
  assert.equal(measured.outlinedOpacity, "1");
  // Disabled on the input alone still dims its label.
  assert.equal(measured.disabledOpacity, "0.38");
  assert.equal(measured.restingOpacity, "1");
  await page.evaluate(() => (window as unknown as FieldWindow).fields.forEach(field => field.destroy()));
  console.log("Passed text field label: floats from the input's own value (filled, outlined) and dims with a disabled input.");
}

export async function checkTextFieldLabelGeometry(page: Page): Promise<void> {
  const measured = await page.evaluate(async () => {
    const { createTextField } = (window as unknown as FieldWindow).inputs;
    const filled = createTextField({ label: "Email", variant: "filled", value: "a@b.c" });
    const animated = createTextField({ label: "Email", variant: "filled" });
    const stage = document.createElement("div");
    const sizes = [["ltr", 120.625], ["rtl", 120.625], ["rtl", 232.625]] as const;
    const outlined = sizes.map(([direction, width]) => {
      const wrapper = document.createElement("div");
      wrapper.dir = direction;
      const field = createTextField({ label: "Email", variant: "outlined", value: "a@b.c" });
      const label = field.element.querySelector("label")!;
      // Exercise the same fractional width in both engines, independent of fonts.
      // The floated inset reads the sizer, so the copy has to be the same width.
      label.style.width = `${width}px`;
      const sizer = field.element.querySelector(".mtrl-text-field__sizer");
      if (sizer instanceof HTMLElement) sizer.style.width = `${width}px`;
      wrapper.append(field.element);
      stage.append(wrapper);
      return { direction, width, field, label };
    });
    stage.append(filled.element, animated.element);
    document.body.append(stage);
    try {
      await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const filledLabel = filled.element.querySelector("label")!.getBoundingClientRect();
      const filledTop = filledLabel.top - filled.field.getBoundingClientRect().top;
      const placed = outlined.map(({ direction, width, field, label }) => {
        const box = label.getBoundingClientRect();
        const frame = field.field.getBoundingClientRect();
        return {
          direction,
          width,
          labelWidth: parseFloat(getComputedStyle(label).width),
          top: box.top - frame.top,
          startInset: direction === "rtl" ? frame.right - box.right : box.left - frame.left,
        };
      });
      const animation = (() => {
        if (matchMedia("(prefers-reduced-motion: reduce)").matches) return null;
        const animatedLabel = animated.element.querySelector("label")!;
        const top = () => animatedLabel.getBoundingClientRect().top - animated.field.getBoundingClientRect().top;
        const restingTop = top();
        animated.setValue("a@b.c");
        const startTop = top();
        for (const transition of animatedLabel.getAnimations()) {
          transition.pause();
          transition.currentTime = transition.effect!.getComputedTiming().duration as number / 2;
        }
        return { restingTop, startTop, midpointTop: top() };
      })();
      return {
        filledTop,
        filledHeight: filledLabel.height,
        placed,
        animation,
      };
    } finally {
      filled.destroy();
      for (const { field } of outlined) field.destroy();
      animated.destroy();
      stage.remove();
    }
  });
  const failures = [];
  if (Math.abs(measured.filledTop - 8) > 0.5) failures.push("filled label top");
  for (const { direction, width, labelWidth, top, startInset } of measured.placed) {
    assert.equal(labelWidth, width, "the outlined label width exercises subpixel float geometry");
    if (Math.abs(top - 8) > 0.75) failures.push(`${direction} ${width}px outlined label top ${top}`);
    if (Math.abs(startInset - 16) > 0.75) failures.push(`${direction} ${width}px outlined label start inset ${startInset}`);
  }
  if (measured.animation) {
    const { restingTop, startTop, midpointTop } = measured.animation;
    if (Math.abs(startTop - restingTop) > 0.5) failures.push("filled label jumps at float start");
    if (midpointTop <= measured.filledTop || midpointTop >= restingTop) failures.push("filled label does not move through the float");
  }
  assert.deepEqual(failures, [], `Text field label geometry ${JSON.stringify(measured)}`);
  console.log(`Passed text field label geometry ${JSON.stringify(measured)}`);
}

type Probe = { element: HTMLElement; input: HTMLInputElement; setError: (e: boolean) => unknown; destroy: () => void };

/**
 * The text field's colours, corners and states against Material 3, rendered
 * from the packed CSS. Each expected colour is the theme role
 * resolved in the same page, so the check follows the theme, not a hex.
 */
export async function checkTextFieldTokens(page: Page): Promise<void> {
  await page.evaluate(() => {
    const state = window as unknown as FieldWindow & { probes: Record<string, Probe> };
    const { createTextField } = state.inputs;
    const icon = '<svg viewBox="0 0 24 24"><path d="M0 0h24v24H0z"/></svg>';
    const make = (config: Record<string, unknown>) => {
      const field = createTextField({ label: "Name", ...config } as never) as unknown as Probe;
      field.element.style.width = "280px";
      field.element.style.margin = "24px";
      document.body.append(field.element);
      return field;
    };
    state.probes = {
      filled: make({ variant: "filled", placeholder: "Type" }),
      outlined: make({ variant: "outlined" }),
      bare: make({ variant: "filled", label: "", placeholder: "Search" }),
      error: make({ variant: "filled", leadingIcon: icon, trailingIcon: icon, prefixText: "$", error: true }),
      outlinedError: make({ variant: "outlined", trailingIcon: icon, error: true }),
      disabled: make({ variant: "filled", disabled: true, supportingText: "Help" }),
      outlinedDisabled: make({ variant: "outlined", disabled: true }),
      errorNoted: make({ variant: "filled", error: true, supportingText: "Help", maxLength: 20 }),
      errorDisabled: make({ variant: "filled", disabled: true, error: true, supportingText: "Help", maxLength: 20 }),
      outlinedErrorDisabled: make({ variant: "outlined", disabled: true, error: true, supportingText: "Help", maxLength: 20 }),
    };
  });
  const read = (script: string) => page.evaluate((code) => {
    const probes = (window as unknown as { probes: Record<string, Probe> }).probes;
    const role = (name: string, alpha?: number): string => {
      const probe = document.createElement("i");
      probe.style.color = alpha === undefined ? `var(--mtrl-sys-color-${name})`
        : `color-mix(in srgb, var(--mtrl-sys-color-${name}) ${alpha * 100}%, transparent)`;
      document.body.append(probe);
      const value = getComputedStyle(probe).color;
      probe.remove();
      return value;
    };
    const q = (name: string, selector: string) => probes[name].element.querySelector(selector) as HTMLElement;
    const style = (name: string, selector: string, pseudo?: string) => getComputedStyle(q(name, selector), pseudo);
    return new Function("probes", "role", "q", "style", code)(probes, role, q, style);
  }, script);
  const hover = async (name: string) => page.locator(`.mtrl-text-field >> nth=${await page.evaluate((n) => [...document.querySelectorAll(".mtrl-text-field")].indexOf((window as unknown as { probes: Record<string, Probe> }).probes[n].element), name)}`).hover().then(() => settle(page)); // the colour transitions have ended

  const rest = await read(`return {
    indicator: style("filled", "input").borderBottomWidth === "0px",
    caret: style("filled", "input").caretColor === role("primary"),
    placeholderUnderLabel: style("filled", "input", "::placeholder").color === "rgba(0, 0, 0, 0)",
    placeholderNoLabel: style("bare", "input", "::placeholder").color === role("on-surface-variant"),
    outlinedLabel: [style("outlined", "label").opacity, style("outlined", "label").color === role("on-surface-variant")],
    errorLeading: style("error", ".mtrl-text-field__leading-icon").color === role("on-surface-variant"),
    errorTrailing: style("error", ".mtrl-text-field__trailing-icon").color === role("error"),
    errorPrefix: style("error", ".mtrl-text-field__prefix").color === role("on-surface"),
    errorCaret: style("error", "input").caretColor === role("error"),
    errorIndicator: [style("error", "input").borderBottomWidth === "0px", getComputedStyle(q("error", ".mtrl-text-field__field"), "::before").opacity],
    icons: [style("error", ".mtrl-text-field__leading-icon").opacity, style("error", ".mtrl-text-field__leading-icon svg").width],
    filledCorners: [
      style("filled", "input").borderTopLeftRadius,
      style("filled", "input").borderTopRightRadius,
      style("filled", "input").borderBottomRightRadius,
      style("filled", "input").borderBottomLeftRadius,
    ],
    outlinedCorners: [
      style("outlined", ".mtrl-text-field__outline-notch").borderTopLeftRadius,
      style("outlined", ".mtrl-text-field__outline-notch").borderTopRightRadius,
      style("outlined", ".mtrl-text-field__outline-notch").borderBottomRightRadius,
      style("outlined", ".mtrl-text-field__outline-notch").borderBottomLeftRadius,
    ],
    disabledFill: [style("disabled", "input").opacity, style("disabled", "input").backgroundColor === role("on-surface", 0.1), style("disabled", "input").borderBottomWidth === "0px"],
    disabledText: style("disabled", "input").color === role("on-surface", 0.38),
    disabledHelper: style("disabled", ".mtrl-text-field__supporting").opacity,
    outlinedDisabledFill: style("outlinedDisabled", "input").backgroundColor,
    errorNoted: [style("errorNoted", ".mtrl-text-field__helper").color, style("errorNoted", ".mtrl-text-field__counter").color].every(c => c === role("error")),
    errorDisabled: {
      label: style("errorDisabled", "label").color === role("on-surface"),
      labelOpacity: style("errorDisabled", "label").opacity,
      helper: style("errorDisabled", ".mtrl-text-field__helper").color === role("on-surface"),
      counter: style("errorDisabled", ".mtrl-text-field__counter").color === role("on-surface"),
      supportingOpacity: style("errorDisabled", ".mtrl-text-field__supporting").opacity,
    },
    outlinedErrorDisabled: {
      label: style("outlinedErrorDisabled", "label").color === role("on-surface"),
      helper: style("outlinedErrorDisabled", ".mtrl-text-field__helper").color === role("on-surface"),
      counter: style("outlinedErrorDisabled", ".mtrl-text-field__counter").color === role("on-surface"),
    },
  };`);
  assert.deepEqual(rest, {
    indicator: true, caret: true, placeholderUnderLabel: true, placeholderNoLabel: true,
    outlinedLabel: ["1", true],
    errorLeading: true, errorTrailing: true, errorPrefix: true, errorCaret: true, errorIndicator: [true, "0"],
    icons: ["1", "24px"],
    filledCorners: ["16px", "16px", "16px", "16px"],
    outlinedCorners: ["16px", "16px", "16px", "16px"],
    disabledFill: ["1", true, true], disabledText: true, disabledHelper: "0.38",
    outlinedDisabledFill: "rgba(0, 0, 0, 0)",
    errorNoted: true,
    errorDisabled: { label: true, labelOpacity: "0.38", helper: true, counter: true, supportingOpacity: "0.38" },
    outlinedErrorDisabled: { label: true, helper: true, counter: true },
  });

  await page.locator(".mtrl-text-field__input").first().focus();
  const focused = await read(`return style("filled", "input", "::placeholder").color === role("on-surface-variant");`);
  assert.equal(focused, true, "the placeholder shows while the field is focused");
  await page.locator(".mtrl-text-field__input").first().blur();

  await hover("filled");
  const filledHover = await read(`return [style("filled", "input").borderBottomWidth === "0px", style("filled", "input").backgroundImage.startsWith("linear-gradient"), style("filled", "label").color === role("on-surface-variant")];`);
  assert.deepEqual(filledHover, [true, true, true], "filled hover: no indicator, state layer, label unchanged");
  await hover("outlined");
  const outlinedHover = await read(`return [style("outlined", ".mtrl-text-field__outline-notch").borderTopColor === role("outline-variant"), style("outlined", "input").backgroundImage.startsWith("linear-gradient"), style("outlined", "label").color === role("on-surface-variant")];`);
  assert.deepEqual(outlinedHover, [true, true, true], "outlined hover: outline stays outline-variant, on-surface hover layer, label stays on-surface-variant");
  await hover("error");
  const errorHover = await read(`return [style("error", "label").color, style("error", ".mtrl-text-field__trailing-icon").color].every(c => c === role("on-error-container"));`);
  assert.equal(errorHover, true, "filled error hover is on-error-container");
  await hover("outlinedError");
  const outlinedErrorHover = await read(`return [style("outlinedError", "label").color, style("outlinedError", ".mtrl-text-field__trailing-icon").color].every(c => c === role("on-error-container"));`);
  assert.equal(outlinedErrorHover, true, "outlined error hover is on-error-container");
  await page.mouse.move(0, 0);

  await page.evaluate(() => Object.values((window as unknown as { probes: Record<string, Probe> }).probes).forEach(field => field.destroy()));
  console.log("Passed text field tokens: indicator, hover layer, caret, placeholder, outlined label, error roles, icons, corners, disabled container and text.");
}

type AnatomyWindow = Window & {
  inputs: { createTextField: typeof createTextField };
  core: { createButton: (config: Record<string, unknown>) => { element: HTMLElement; destroy: () => void } };
  createSelect: (config: Record<string, unknown>) => { element: HTMLElement; open: () => unknown; destroy: () => void };
  anatomy: { destroy: () => void }[];
};

/**
 * The field and its supporting text row: the field stays 56px and
 * lines up with a button. The helper adds a 2dp gap and its lines, or a 4dp
 * gap with the 3.16 opt-in. A long helper wraps and pushes what follows.
 * A select's menu opens against the field itself.
 */
export async function checkTextFieldAnatomy(page: Page, compatibilityCss: string): Promise<void> {
  const measured = await page.evaluate(async (compatibilityCss) => {
    const w = window as unknown as AnatomyWindow;
    const stage = document.createElement("div");
    stage.style.cssText = "position:absolute;left:0;top:600px;width:600px";
    document.body.append(stage);
    const row = (...children: HTMLElement[]) => {
      const line = document.createElement("div");
      line.style.cssText = "display:flex;align-items:center;gap:8px;margin:0 0 24px";
      line.append(...children);
      stage.append(line);
      return line;
    };
    const plain = w.inputs.createTextField({ label: "Name" });
    const button = w.core.createButton({ text: "Save", variant: "filled" });
    row(plain.element, button.element);
    const helped = w.inputs.createTextField({ label: "Name", supportingText: "As on your passport", maxLength: 20 });
    row(helped.element);
    const wrapped = w.inputs.createTextField({ label: "Name", supportingText: "A helper long enough that it has to wrap onto a second line under the field" });
    wrapped.element.style.width = "280px";
    stage.append(wrapped.element);
    const after = document.createElement("p");
    after.textContent = "After";
    after.style.margin = "0";
    stage.append(after);
    const select = w.createSelect({ label: "Pet", supportingText: "Pick one", options: [{ id: "cat", text: "Cat" }, { id: "dog", text: "Dog" }] });
    // Near the top, with room below, so the menu opens downwards.
    const top = document.createElement("div");
    top.style.cssText = "position:fixed;left:24px;top:24px";
    top.append(select.element);
    document.body.append(top);
    w.anatomy = [plain, button, helped, wrapped, select];
    const box = (el: Element) => el.getBoundingClientRect();
    const centre = (el: Element) => box(el).top + box(el).height / 2;
    const field = (el: HTMLElement) => el.querySelector(".mtrl-text-field__field") as HTMLElement;
    select.open();
    await new Promise((resolve) => setTimeout(resolve, 400));
    const menu = document.querySelector(".mtrl-select__menu") as HTMLElement;
    const rowHeight = (el: HTMLElement) => box(el).height - box(field(el)).height;
    const defaults = {
      plainHeight: box(plain.element).height,
      centred: Math.abs(centre(plain.element) - centre(button.element)) < 0.5,
      helpedField: box(field(helped.element)).height,
      helpedRow: rowHeight(helped.element),
      counterAtEnd: Math.abs(box(helped.element.querySelector(".mtrl-text-field__counter")!).right - (box(helped.element).right - 16)) < 0.5,
      wrappedRow: rowHeight(wrapped.element),
      afterBelow: box(after).top >= box(wrapped.element).bottom - 0.5,
      menuGap: box(menu).top - box(field(select.element)).bottom,
      menuBelowHelper: box(menu).top >= box(select.element).bottom - 0.5,
    };
    const sheet = document.createElement("style");
    sheet.textContent = compatibilityCss;
    document.head.append(sheet);
    stage.setAttribute("data-material-compat", "3.16");
    const compatRows = [rowHeight(helped.element), rowHeight(wrapped.element)];
    stage.removeAttribute("data-material-compat");
    sheet.remove();
    return { ...defaults, compatRows };
  }, compatibilityCss);
  assert.equal(measured.plainHeight, 56, "a field without a helper is 56px");
  assert.equal(measured.centred, true, "it lines up with a button in a row");
  assert.equal(measured.helpedField, 56, "the helper row leaves the field at 56px");
  // M3 measurements table: expressive supporting text height 12dp with the
  // 2dp top padding; baseline (3.16 opt-in here) 16dp with 4dp.
  assert.equal(measured.helpedRow, 14, "the row adds a 2dp gap and its 12dp line");
  assert.equal(measured.counterAtEnd, true, "the counter ends 16dp in from the field's end");
  assert.equal(measured.wrappedRow, 26, "a helper that wraps adds its second line");
  assert.deepEqual(measured.compatRows, [20, 36], "the 3.16 opt-in keeps the 4dp helper gap");
  assert.equal(measured.afterBelow, true, "what follows sits below the wrapped helper");
  assert.ok(Math.abs(measured.menuGap) < 1, `the select's menu opens against the field, gap ${measured.menuGap}px`);
  assert.equal(measured.menuBelowHelper, false, "the menu does not drop below the helper row");
  await page.evaluate(() => (window as unknown as AnatomyWindow).anatomy.forEach((part) => part.destroy()));
  console.log("Passed text field anatomy: the 56px field aligns with a button, helpers wrap with a 2dp default or 4dp opt-in gap, and the select menu opens against the field.");
}

/**
 * While the label rests in the input area it is all that area shows.
 * In both variants, with and without a leading icon, enabled,
 * disabled, empty or with a value, no painted placeholder overlaps the label's
 * text, and the prefix and suffix show only once the label has floated. The
 * disabled input's -webkit-text-fill-color is inherited by the placeholder and
 * paints over its color, so the paint is read from the fill.
 */
export async function checkTextFieldPlaceholder(page: Page): Promise<void> {
  const cases = await page.evaluate(async () => {
    const { createTextField } = (window as unknown as FieldWindow).inputs;
    const icon = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8"/></svg>';
    const rows: { name: string; painted: boolean; overlaps: boolean; affixes: number[] }[] = [];
    for (const variant of ["filled", "outlined"] as const) {
      for (const withIcon of [false, true]) {
        for (const disabled of [false, true]) {
          for (const value of ["", "Ada"]) {
            for (const focus of disabled ? [false] : [false, true]) {
              const field = createTextField({
                variant, label: "Name", placeholder: "Enter your name", supportingText: "Helper", disabled, value,
                prefixText: "$", suffixText: "USD",
                ...(withIcon ? { leadingIcon: icon } : {}),
              });
              field.element.style.width = "280px";
              document.body.append(field.element);
              const input = field.element.querySelector("input") as HTMLInputElement;
              const label = field.element.querySelector("label") as HTMLElement;
              if (focus) input.focus();
              await new Promise((resolve) => setTimeout(resolve, 300));
              const fill = getComputedStyle(input, "::placeholder").webkitTextFillColor;
              const painted = input.value === "" && !/^rgba\(0, 0, 0, 0\)$|transparent|\/ 0\)$/.test(fill);
              // The placeholder's em box, centred in the content box as the input centres its line
              const box = input.getBoundingClientRect();
              const s = getComputedStyle(input);
              const mid = (box.top + parseFloat(s.paddingTop) + box.bottom - parseFloat(s.paddingBottom)) / 2;
              const em = parseFloat(s.fontSize);
              const range = document.createRange();
              range.selectNodeContents(label);
              const text = range.getBoundingClientRect();
              const overlaps = text.top < mid + em / 2 && text.bottom > mid - em / 2
                && text.left < box.right - parseFloat(s.paddingRight) && text.right > box.left + parseFloat(s.paddingLeft);
              const affixes = [".mtrl-text-field__prefix", ".mtrl-text-field__suffix"]
                .map((selector) => Number(getComputedStyle(field.element.querySelector(selector) as HTMLElement).opacity));
              rows.push({ name: `${variant} icon=${withIcon} disabled=${disabled} value=${value !== ""} focused=${focus}`, painted, overlaps, affixes });
              field.destroy();
            }
          }
        }
      }
    }
    return rows;
  });
  assert.equal(cases.length, 24);
  for (const row of cases) {
    assert.ok(!(row.painted && row.overlaps), `${row.name}: the placeholder paints over the label`);
    // Resting: the affixes are hidden. Floated: they show, dimmed when disabled.
    if (row.overlaps) assert.deepEqual(row.affixes, [0, 0], `${row.name}: the prefix and suffix show beside the resting label`);
    else assert.ok(row.affixes.every((opacity) => opacity > 0.3), `${row.name}: the floated label's prefix and suffix are hidden (${row.affixes})`);
  }
  // The checks see both sides: a focused empty field shows its placeholder, a resting one does not.
  assert.ok(cases.some((row) => row.painted), "no case painted its placeholder");
  assert.ok(cases.some((row) => row.overlaps), "no case rested its label over the text");
  console.log("Passed text field resting label: 24 cases, filled and outlined, icon, disabled, value, focus — no placeholder, prefix or suffix beside the resting label; affixes once it floats.");
}

/**
 * The accessibility the text field draws, measured in the browser:
 * an interactive trailing icon is an icon button with a 48dp target and a 40dp
 * round state layer, after the input in the tab order, with a focus ring only
 * from the keyboard; decorative icons take no focus; and a required outlined
 * field's notch opens wide enough for the label and its asterisk.
 */
export async function checkTextFieldA11y(page: Page): Promise<void> {
  const icon = '<svg viewBox="0 0 24 24" width="24" height="24"><circle cx="12" cy="12" r="8"/></svg>';
  const measured = await page.evaluate(async (icon) => {
    const { createTextField } = (window as unknown as FieldWindow).inputs;
    const host = document.createElement("div");
    host.style.cssText = "padding: 24px; width: 320px";
    document.body.append(host);
    const make = (config: Record<string, unknown>) => {
      const field = createTextField({ label: "Email", ...config } as never);
      host.append(field.element);
      return field;
    };
    const interactive = make({ variant: "outlined", trailingIcon: icon, trailingIconLabel: "Clear" });
    const decorative = make({ variant: "filled", leadingIcon: icon, trailingIcon: icon });
    const required = make({ variant: "outlined", required: true, value: "a@b.c" });
    await new Promise((resolve) => setTimeout(resolve, 300));

    const button = interactive.trailingIcon as HTMLButtonElement;
    const box = button.getBoundingClientRect();
    const target = getComputedStyle(button, "::after");
    const iconBox = button.querySelector("svg")!.getBoundingClientRect();
    const field = interactive.field.getBoundingClientRect();

    const notch = required.element.querySelector<HTMLElement>(".mtrl-text-field__outline-notch")!;
    const label = required.element.querySelector("label")!;
    const asterisk = required.element.querySelector<HTMLElement>(".mtrl-text-field__required")!;

    const result = {
      tag: button.tagName,
      size: [Math.round(box.width), Math.round(box.height)],
      target: [parseFloat(target.width), parseFloat(target.height)],
      radius: getComputedStyle(button).borderRadius,
      // The icon keeps the decorative icon's centre: 16dp from the field's end
      iconFromEnd: Math.round(field.right - (iconBox.left + iconBox.width / 2)),
      decorativeFocusable: [decorative.leadingIcon, decorative.trailingIcon].map((el) => (el as HTMLElement).tabIndex >= 0),
      notchCoversLabel: notch.getBoundingClientRect().width >= label.getBoundingClientRect().width,
      asteriskInLabel: label.contains(asterisk) && getComputedStyle(asterisk).color === getComputedStyle(label).color,
    };
    return result;
  }, icon);

  assert.equal(measured.tag, "BUTTON");
  assert.deepEqual(measured.size, [40, 40], "the state layer is 40dp round the icon");
  assert.deepEqual(measured.target, [48, 48], "the target is 48dp");
  assert.equal(measured.radius, "50%");
  assert.equal(measured.iconFromEnd, 24, "the icon's centre stays 24dp from the field's end (12dp gap + 12dp half icon)");
  assert.deepEqual(measured.decorativeFocusable, [false, false], "decorative icons take no focus");
  assert.equal(measured.notchCoversLabel, true, "the notch opens round the label and its asterisk");
  assert.equal(measured.asteriskInLabel, true, "the asterisk is in the label, in its colour");

  // Tab: the input, then the button; a focus ring from the keyboard only
  const input = page.locator(".mtrl-text-field--outlined input").first();
  await input.focus();
  await page.keyboard.press("Tab");
  const keyboard = await page.evaluate(() => {
    const active = document.activeElement as HTMLElement;
    return { isButton: active.matches(".mtrl-text-field__trailing-icon--button"), outline: getComputedStyle(active).outlineStyle };
  });
  assert.deepEqual(keyboard, { isButton: true, outline: "solid" }, "Tab reaches the trailing button, with a focus ring");
  const clicked = await page.evaluate(() => {
    const button = document.querySelector<HTMLButtonElement>(".mtrl-text-field__trailing-icon--button")!;
    button.blur();
    button.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
    button.focus({ focusVisible: false } as FocusOptions);
    return getComputedStyle(button).outlineStyle;
  });
  assert.equal(clicked, "none", "no focus ring from a pointer");
  await page.evaluate(() => document.querySelectorAll(".mtrl-text-field").forEach((el) => el.closest("div")?.remove()));
  console.log("Passed text field accessibility: trailing icon button (40dp layer, 48dp target, tab order, keyboard focus ring), decorative icons unfocusable, the notch round the asterisk.");
}

/**
 * Placement set up late equals placement set up at creation. A plain
 * filled field installs no observers and measures nothing until a setter gives
 * it something to place; each of those setters must leave the field exactly as
 * a field created with that config: notch, input padding, label place and
 * scale, at rest and floated, and again after the window resizes.
 */
export async function checkTextFieldLatePlacement(page: Page): Promise<void> {
  const icon = '<svg viewBox="0 0 24 24" width="24" height="24"><circle cx="12" cy="12" r="8"/></svg>';
  const cases: Array<[string, Record<string, unknown>, string]> = [
    ["outlined", { variant: "outlined" }, "setVariant"],
    ["prefix", { prefixText: "$" }, "setPrefixText"],
    ["suffix", { suffixText: "USD" }, "setSuffixText"],
    ["leading icon", { leadingIcon: icon }, "setLeadingIcon"],
    ["outlined prefix", { variant: "outlined", prefixText: "$" }, "setPrefixText"],
    ["outlined compact", { variant: "outlined", density: "compact" }, "setDensity"],
  ];
  const read = async () => page.evaluate(async ({ cases, icon }) => {
    const { createTextField } = (window as unknown as FieldWindow).inputs;
    const settle = () => new Promise((resolve) => setTimeout(resolve, 350));
    const host = document.createElement("div");
    host.id = "late";
    host.style.cssText = "padding: 24px; width: 320px";
    document.body.append(host);
    const shape = (field: { element: HTMLElement }) => {
      const input = field.element.querySelector("input") as HTMLInputElement;
      const label = field.element.querySelector("label") as HTMLElement;
      const notch = field.element.querySelector<HTMLElement>(".mtrl-text-field__outline-notch");
      const s = getComputedStyle(input);
      return {
        padding: [s.paddingLeft, s.paddingRight],
        label: [getComputedStyle(label).left, getComputedStyle(label).transform],
        notch: notch ? [Math.round(notch.getBoundingClientRect().width), field.element.querySelector(".mtrl-text-field__outline--notched") !== null] : null,
      };
    };
    const rows: Record<string, unknown> = {};
    for (const [name, config, setter] of cases) {
      const early = createTextField({ label: "Amount", ...config } as never);
      // Late: the same field built plain (outlined when only the setter under test is late), then changed
      const base = setter === "setVariant" ? {} : Object.fromEntries(Object.entries(config).filter(([key]) => key === "variant"));
      const late = createTextField({ label: "Amount", ...base } as never);
      host.append(early.element, late.element);
      await settle();
      const call: Record<string, () => void> = {
        setVariant: () => late.setVariant("outlined"),
        setPrefixText: () => late.setPrefixText("$"),
        setSuffixText: () => late.setSuffixText("USD"),
        setLeadingIcon: () => late.setLeadingIcon(icon),
        setDensity: () => late.setDensity("compact"),
      };
      call[setter]!();
      await settle();
      const rest = { early: shape(early), late: shape(late) };
      early.setValue("12");
      late.setValue("12");
      await settle();
      rows[name] = { rest, floated: { early: shape(early), late: shape(late) } };
    }
    return rows;
  }, { cases, icon });

  const compare = (rows: Record<string, { rest: { early: unknown; late: unknown }; floated: { early: unknown; late: unknown } }>, when: string) => {
    for (const [name, row] of Object.entries(rows)) {
      assert.deepEqual(row.rest.late, row.rest.early, `${name} (${when}), at rest: set late, the field is placed as one created with it`);
      assert.deepEqual(row.floated.late, row.floated.early, `${name} (${when}), floated`);
    }
  };
  const rows = await read() as never;
  compare(rows, "as created");
  // The window resizes: a late field's listener is there too
  await page.evaluate(() => document.getElementById("late")?.remove());
  const before = page.viewportSize();
  await page.setViewportSize({ width: 420, height: before?.height ?? 300 });
  const resized = await read() as never;
  compare(resized, "after a resize");
  await page.evaluate(() => document.getElementById("late")?.remove());
  if (before) await page.setViewportSize(before);
  console.log(`Passed text field late placement: ${cases.length} setters on a plain field place it as a field created with them, at rest and floated, and after a resize.`);
}

type LayoutBox = { start: number; end: number; top: number; bottom: number; width: number };
type LayoutRow = {
  name: string;
  rtl: boolean;
  textStart: number;
  textEnd: number;
  textTop: number;
  label: LayoutBox | null;
  leading: LayoutBox | null;
  trailing: LayoutBox | null;
  prefix: LayoutBox | null;
  suffix: LayoutBox | null;
};

/**
 * The text field's layout against the M3 measurements, rendered from
 * the packed CSS: filled and outlined, default and compact, left to right and
 * right to left, built by the factory or as `<m-text-field>`. Every distance is
 * from the container's start edge (its end edge for `…End`), so one expectation
 * covers both directions.
 *
 * Right to left is a `dir` on an ancestor of the field: for `<m-text-field>`
 * that ancestor is outside the shadow root, where the stylesheet's `[dir]`
 * selectors do not reach.
 */
export async function checkTextFieldLayout(page: Page, api: "factory" | "element"): Promise<void> {
  const rows = await page.evaluate(async (api) => {
    const icon = '<svg viewBox="0 0 24 24"><path d="M3 3h18v18H3z"/></svg>';
    const cases: [string, Record<string, string>][] = [
      ["leading icon", { leadingIcon: icon }],
      ["leading icon, value", { leadingIcon: icon, value: "Ada" }],
      ["trailing icon, value", { trailingIcon: icon, value: "Ada" }],
      ["both icons, value", { leadingIcon: icon, trailingIcon: icon, value: "Ada" }],
      ["prefix, value", { prefixText: "$", value: "12" }],
      ["suffix, value", { suffixText: "kg", value: "12" }],
      ["leading icon, prefix, value", { leadingIcon: icon, prefixText: "$", value: "12" }],
      ["trailing icon, suffix, value", { trailingIcon: icon, suffixText: "kg", value: "12" }],
      ["label", {}],
      ["label, value", { value: "Ada" }],
      ["no label, value", { label: "", value: "Ada" }],
      ["multiline", { type: "multiline" }],
      ["multiline, value", { type: "multiline", value: "Ada" }],
      ["multiline, no label, value", { type: "multiline", label: "", value: "Ada" }],
    ];
    const stage = document.createElement("div");
    document.body.append(stage);
    const mounted: { name: string; root: HTMLElement; rtl: boolean; destroy?: () => void }[] = [];
    for (const variant of ["filled", "outlined"]) for (const density of ["default", "compact"]) for (const dir of ["ltr", "rtl"]) {
      for (const [name, extra] of cases) {
        const cell = document.createElement("div");
        cell.dir = dir;
        cell.style.cssText = "width:280px;margin:0 0 8px";
        stage.append(cell);
        const config: Record<string, string> = { label: "Label", variant, density, ...extra };
        let root: HTMLElement;
        let destroy: (() => void) | undefined;
        if (api === "factory") {
          const field = (window as unknown as FieldWindow).inputs.createTextField(config as never);
          field.element.style.width = "280px";
          cell.append(field.element);
          // A textarea ignores the value attribute the factory writes
          if (config.type === "multiline" && config.value) field.setValue(config.value);
          root = field.element;
          destroy = () => field.destroy();
        } else {
          const host = document.createElement("m-text-field");
          for (const [key, value] of Object.entries(config)) if (value !== "") host.setAttribute(key.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`), value);
          host.style.cssText = "display:inline-block;width:280px";
          cell.append(host);
          root = host.shadowRoot?.firstElementChild as HTMLElement;
        }
        mounted.push({ name: `${variant}, ${density}, ${dir}, ${name}`, root, rtl: dir === "rtl", destroy });
      }
    }
    // Past the label's float and the placement pass
    await new Promise((resolve) => setTimeout(resolve, 500));
    const px = (value: string) => parseFloat(value) || 0;
    const round = (value: number) => Math.round(value * 100) / 100;
    const rows = mounted.map(({ name, root, rtl }) => {
      const part = (suffix: string) => root.querySelector<HTMLElement>(`.mtrl-text-field__${suffix}`);
      const field = part("field")!.getBoundingClientRect();
      const box = (el: HTMLElement | null) => {
        if (!el) return null;
        const b = el.getBoundingClientRect();
        return {
          start: round(rtl ? field.right - b.right : b.left - field.left),
          end: round(rtl ? b.left - field.left : field.right - b.right),
          top: round(b.top - field.top),
          bottom: round(b.bottom - field.top),
          width: round(b.width),
        };
      };
      const input = part("input")!;
      const style = getComputedStyle(input);
      const inset = box(input)!;
      const [left, right] = [px(style.paddingLeft) + px(style.borderLeftWidth), px(style.paddingRight) + px(style.borderRightWidth)];
      // The first line's box: at the padding edge in a textarea, centred in an input
      const content = input.getBoundingClientRect().height - px(style.borderTopWidth) - px(style.borderBottomWidth) - px(style.paddingTop) - px(style.paddingBottom);
      const lead = input.tagName === "TEXTAREA" ? 0 : (content - px(style.lineHeight)) / 2;
      return {
        name,
        rtl,
        textStart: round(inset.start + (rtl ? right : left)),
        textEnd: round(inset.end + (rtl ? left : right)),
        textTop: round(inset.top + px(style.borderTopWidth) + px(style.paddingTop) + lead),
        label: box(part("label")),
        leading: box(part("leading-icon")),
        trailing: box(part("trailing-icon")),
        prefix: box(part("prefix")),
        suffix: box(part("suffix")),
      };
    });
    mounted.forEach((field) => field.destroy?.());
    stage.remove();
    return rows;
  }, api) as LayoutRow[];

  const round = (value: number) => Math.round(value * 100) / 100;
  // Every failure is reported, not only the first
  const failures: string[] = [];
  const expect = (ok: boolean, message: string): void => { if (!ok) failures.push(message); };
  assert.equal(rows.length, 112);
  const webkit = page.context().browser()?.browserType().name() === "webkit";
  const named = new Map(rows.map((row) => [row.name, row]));
  for (const row of rows) {
    const { name } = row;
    const floated = name.endsWith("value");
    // 1. Icons: 12dp in from the edge ("Left/right padding with icons 12dp"),
    // then 16dp to what follows ("Padding between icons and text 16dp",
    // m3.material.io text fields, measurements). With the 24dp icon that is
    // 52dp in, as Compose's 48dp icon box plus 4dp is. Compact keeps the 24dp
    // box: density never moves icons, so its content starts there too.
    const beside = (icon: LayoutBox | null, edge: "start" | "end"): number => (icon ? icon[edge] + icon.width + 16 : 16);
    const content = { start: beside(row.leading, "start"), end: beside(row.trailing, "end") };
    if (row.leading) {
      expect(row.leading.start === 12, `${name}: the leading icon is 12dp in (${row.leading.start})`);
      expect(content.start === 52, `${name}: a 24dp icon puts the content 52dp in (${content.start})`);
    }
    if (row.trailing) {
      expect(row.trailing.end === 12, `${name}: the trailing icon is 12dp in (${row.trailing.end})`);
      expect(content.end === 52, `${name}: a 24dp icon ends the content 52dp in (${content.end})`);
    }
    // 2. The content: a prefix, the text, a suffix. An affix starts where the
    // content does (TextFieldPadding 16dp, or after the icon) and is 2dp from
    // the text (PrefixSuffixTextPadding). The prefix follows the leading icon
    // box and the text the prefix (Compose TextFieldImpl:
    // `prefixPlaceable?.placeRelativeWithLayer(leadingPlaceable.widthOrZero, …)`,
    // `textHorizontalPosition = leadingPlaceable.widthOrZero + prefixPlaceable.widthOrZero`).
    // The text was sized from the affix alone, so beside an icon it began
    // under the icon, before the prefix.
    const near = (a: number, b: number): boolean => Math.abs(a - b) < 0.05;
    if (row.prefix) expect(row.prefix.start === content.start, `${name}: the prefix starts ${content.start}dp in (${row.prefix.start})`);
    if (row.suffix) expect(row.suffix.end === content.end, `${name}: the suffix ends ${content.end}dp in (${row.suffix.end})`);
    const text = {
      start: row.prefix ? row.prefix.start + row.prefix.width + 2 : content.start,
      end: row.suffix ? row.suffix.end + row.suffix.width + 2 : content.end,
    };
    expect(near(row.textStart, text.start), `${name}: the text starts ${round(text.start)}dp in${row.prefix ? ", 2dp after the prefix" : ""} (${row.textStart})`);
    expect(near(row.textEnd, text.end), `${name}: the text ends ${round(text.end)}dp in${row.suffix ? ", 2dp before the suffix" : ""} (${row.textEnd})`);
    // The label starts where the content does, not after a prefix ("Prefix/suffix
    // does not get applied to label"), resting and floated, in both Expressive
    // variants (outlined floats inside like filled, no notch).
    if (row.label) {
      const label = content.start;
      // WebKit's transformed RTL label rect can differ by about 0.05px.
      const tolerance = webkit && row.rtl && floated ? 0.1 : 0;
      expect(Math.abs(row.label.start - label) <= tolerance, `${name}: the label starts ${label}dp in (${row.label.start})`);
    }

    // 3. Vertical metrics (m3.material.io: "Top/bottom padding 8dp", label
    // "Vertically centered"; Compose: `TextFieldWithLabelVerticalPadding 8.dp`,
    // `textPosition = topPaddingValue + labelPlaceable.height`, the outlined
    // floated label `endY = -(it.height / 2)`, 16dp all round without a label).
    // Compact has no M3 measure: it keeps the two rules that are not numbers,
    // the outlined label centred on the edge and an unlabelled line centred.
    // It keeps Body Large too (density never moves type), so that line is
    // 24dp where the old compact's was 20dp: centred in the 40dp box it
    // starts 8dp down, not 10.
    const standard = name.includes("default");
    if (!name.includes("multiline")) {
      if (standard && row.label) expect(row.textTop === 24, `${name}: under the label, the text starts 24dp down (${row.textTop})`);
      if (!row.label) expect(row.textTop === (standard ? 16 : 8), `${name}: without a label the text is centred, ${standard ? 16 : 8}dp down (${row.textTop})`);
    }
    if (row.label && floated) {
      const centre = round((row.label.top + row.label.bottom) / 2);
      // Both Expressive variants float the 16dp label line 8dp down in the
      // default field: its centre 16dp down (compact 8dp down, centre 8dp).
      if (standard) expect(centre === 16, `${name}: the floated label's line is centred 16dp down (${centre})`);
      else expect(centre === 8, `${name}: the compact floated label's line is centred 8dp down (${centre})`);
    }
    // An affix is on the text's line (`placeRelativeWithLayer(…, yOffset + textPosition)`)
    if (!name.includes("multiline")) {
      for (const affix of [row.prefix, row.suffix]) {
        if (affix) expect(near(affix.top, row.textTop), `${name}: the affix is on the text's line (${affix.top} against ${row.textTop})`);
      }
    }

    // 4. Multiline. The first line and the label are where a single-line
    // field has them: Compose places the text with no singleLine branch
    // (`textPosition = topPaddingValue + labelPlaceable.height`: 8 + 16 = 24dp
    // filled; outlined and an unlabelled field at the 16dp padding). The
    // textarea's own 12dp put the first line under the floated label.
    if (name.includes("multiline")) {
      const [group] = name.split(", multiline");
      const single = named.get(`${group}, label${name.endsWith("value") ? ", value" : ""}`)!;
      const labelled = !name.includes("no label");
      if (name.includes("default")) {
        const top = labelled ? 24 : 16;
        expect(row.textTop === top, `${name}: the first line starts ${top}dp down (${row.textTop})`);
        if (labelled && !name.endsWith("value")) expect(row.label!.top === 16, `${name}: the resting label is on the first line, 16dp down (${row.label!.top})`);
      } else if (labelled) {
        // Compact has no M3 measure: the first line is the single-line field's, to the pixel
        expect(Math.abs(row.textTop - single.textTop) <= 0.5, `${name}: the first line is where the single-line field's text is (${row.textTop} against ${single.textTop})`);
      } else {
        // Without a label, where the Body Large line is centred in the 40px box
        expect(row.textTop === 8, `${name}: the first line starts 8px down (${row.textTop})`);
      }
      if (labelled) {
        expect(row.label!.top === single.label!.top, `${name}: the label is where the single-line field's is (${row.label!.top} against ${single.label!.top})`);
        if (name.endsWith("value")) {
          const overlap = round(row.label!.bottom - row.textTop);
          const allowed = round(single.label!.bottom - single.textTop);
          expect(overlap <= Math.max(0, allowed), `${name}: the floated label's box ends ${overlap}px into the first line (a single-line field: ${allowed}px)`);
        }
      }
    }
  }
  assert.deepEqual(failures, [], `${failures.length} of the layout assertions failed`);
  console.log(`Passed text field layout (${api}): ${rows.length} fields, filled and outlined, default and compact, left to right and right to left — icons 12dp in and 16dp from the content, an affix 2dp from the text, the label at the content's start; 8dp above the filled label's line and under the text, the outlined label on the edge; a multiline field's first line clear of its label.`);
}

/**
 * The filled field's focus indicator and reduced motion: its fade
 * runs on the motion tokens, and with `prefers-reduced-motion: reduce` it does
 * not run, as the label, the outline, the icons and the affixes already do not.
 * No M3 source gives a number here: the tokens are the library's.
 *
 * The check sets the preference for both readings and hands the page back
 * with `restore`, the value its caller runs under (`"reduce"` in check-core
 * from the ripple case on, none in check-elements).
 */
export async function checkTextFieldReducedMotion(page: Page, api: "factory" | "element", restore: "reduce" | "no-preference" | null): Promise<void> {
  const read = () => page.evaluate((api) => {
    let root: HTMLElement;
    let destroy: () => void;
    if (api === "factory") {
      const field = (window as unknown as FieldWindow).inputs.createTextField({ label: "Name", variant: "filled" });
      document.body.append(field.element);
      root = field.element;
      destroy = () => field.destroy();
    } else {
      const host = document.createElement("m-text-field");
      host.setAttribute("label", "Name");
      document.body.append(host);
      root = host.shadowRoot?.firstElementChild as HTMLElement;
      destroy = () => host.remove();
    }
    const indicator = getComputedStyle(root.querySelector(".mtrl-text-field__field") as HTMLElement, "::before");
    const result = { property: indicator.transitionProperty, duration: indicator.transitionDuration, easing: indicator.transitionTimingFunction };
    destroy();
    return result;
  }, api);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const moving = await read();
  assert.deepEqual(moving, { property: "opacity", duration: "0.2s", easing: "cubic-bezier(0.2, 0, 0, 1)" },
    "the indicator fades on the motion tokens: duration-short4, easing-standard");
  await page.emulateMedia({ reducedMotion: "reduce" });
  const reduced = await read();
  await page.emulateMedia({ reducedMotion: restore });
  assert.equal(reduced.duration, "0s", `with reduced motion the indicator has no transition (${reduced.property} ${reduced.duration})`);
  console.log(`Passed text field reduced motion (${api}): the filled indicator fades on the motion tokens, and not at all with reduced motion.`);
}

/** The part of a DevTools DOM node this check walks. */
type DevtoolsNode = {
  nodeId: number;
  nodeName: string;
  attributes?: string[];
  children?: DevtoolsNode[];
  shadowRoots?: DevtoolsNode[];
};

/** The UA cancel button under `input`: a shadow part no page selector or style read can see. */
const devtoolsCancelButton = (node: DevtoolsNode): DevtoolsNode | null => {
  const attributes = node.attributes ?? [];
  for (let i = 0; i < attributes.length; i += 2) if (attributes[i] === "pseudo" && attributes[i + 1] === "-webkit-search-cancel-button") return node;
  for (const child of [...(node.children ?? []), ...(node.shadowRoots ?? [])]) {
    const found = devtoolsCancelButton(child);
    if (found) return found;
  }
  return null;
};

/**
 * Chromium draws its own clear button into a `type="search"` input — the
 * `::-webkit-search-cancel-button` shadow part, which `appearance: none` on
 * the input does not remove. A field that draws a trailing icon of its own
 * shows both (the double × on md3.io's Search scenario), so it must hide the
 * browser's; a search field without one keeps it. The part lives in the
 * input's user-agent shadow root, invisible to `getComputedStyle` on the
 * input, so its computed display is read over the DevTools protocol (this
 * check is Chromium's; the part is Blink's and WebKit's).
 */
export async function checkTextFieldSearchCancel(page: Page, api: "factory" | "element"): Promise<void> {
  const ids = await page.evaluate(async (api) => {
    const icon = '<svg viewBox="0 0 24 24"><path d="M3 3h18v18H3z"/></svg>';
    const stage = document.createElement("div");
    stage.id = "search-cancel-stage";
    document.body.append(stage);
    const mounted: { destroy: () => void }[] = [];
    const make = (id: string, config: Record<string, string>) => {
      const cell = document.createElement("div");
      cell.style.cssText = "width:280px;margin:0 0 8px";
      stage.append(cell);
      if (api === "factory") {
        const field = (window as unknown as FieldWindow).inputs.createTextField({ label: "Search", value: "Trail", ...config } as never);
        field.element.id = id;
        cell.append(field.element);
        mounted.push({ destroy: () => field.destroy() });
      } else {
        const host = document.createElement("m-text-field");
        for (const [key, value] of Object.entries({ label: "Search", value: "Trail", ...config })) host.setAttribute(key.replace(/[A-Z]/g, (character) => `-${character.toLowerCase()}`), value);
        host.id = id;
        cell.append(host);
      }
    };
    make("search-cancel-with-icon", { type: "search", trailingIcon: icon, trailingIconLabel: "Clear" });
    make("search-cancel-without-icon", { type: "search" });
    // Past the element upgrade and the field's placement pass
    await new Promise((resolve) => setTimeout(resolve, 300));
    (window as unknown as FieldWindow).fields = mounted;
    return ["search-cancel-with-icon", "search-cancel-without-icon"];
  }, api);

  const client = await page.context().newCDPSession(page);
  await client.send("DOM.enable");
  await client.send("CSS.enable");
  const { root } = await client.send("DOM.getDocument", { depth: -1, pierce: true }) as unknown as { root: DevtoolsNode };
  // The input under each mounted field, by the nearest ancestor or host id
  const inputs = new Map<string, DevtoolsNode>();
  const visit = (node: DevtoolsNode, owner: string): void => {
    let current = owner;
    const attributes = node.attributes ?? [];
    for (let i = 0; i < attributes.length; i += 2) if (attributes[i] === "id" && ids.includes(attributes[i + 1]!)) current = attributes[i + 1]!;
    if (node.nodeName === "INPUT") inputs.set(current, node);
    for (const child of node.children ?? []) visit(child, current);
    for (const shadow of node.shadowRoots ?? []) visit(shadow, current);
  };
  visit(root, "");
  const display = async (id: string): Promise<string> => {
    const input = inputs.get(id);
    assert.ok(input, `${id}: the field's input is in the DevTools tree`);
    const cancel = devtoolsCancelButton(input);
    assert.ok(cancel, `${id}: Chromium's search cancel button is under the input`);
    const { computedStyle } = await client.send("CSS.getComputedStyleForNode", { nodeId: cancel.nodeId }) as unknown as { computedStyle: { name: string; value: string }[] };
    return computedStyle.find((entry) => entry.name === "display")?.value ?? "";
  };
  const withIcon = await display("search-cancel-with-icon");
  const withoutIcon = await display("search-cancel-without-icon");
  await client.detach();
  await page.evaluate(() => {
    const state = window as unknown as FieldWindow;
    state.fields.forEach((field) => field.destroy());
    state.fields = [];
    document.getElementById("search-cancel-stage")?.remove();
  });
  assert.equal(withIcon, "none", `the field's own trailing icon must hide the browser's clear button (display: ${withIcon})`);
  assert.notEqual(withoutIcon, "none", "a field with no trailing icon of its own keeps the browser's clear button");
  console.log(`Passed text field search (${api}): a trailing icon of its own hides the browser's clear button; without one the field keeps it.`);
}
