// src/ssr/styles.ts
import { hostStyleText, SHADOW_BASE_STYLES, type ElementSpec, type ElementComponent } from "../elements/define";
import { rewriteStylePrefix, styleNames, styleText } from "../elements/styles";
import { PREFIX } from "../core/config";
import { escapeAttribute, rawText } from "./serialize";
import { pruneStyles } from "./prune-styles";
import type { RenderOptions } from "./render-element";

/**
 * The floated label's first paint is the same in every direction (#1066).
 * A CSS-only `direction: rtl` is invisible to `:dir()` and `[dir]`, so the
 * emitted sheet's physical `transform-origin` anchored the label's
 * `scale(0.75)` at the left edge even when the stylesheet direction is rtl.
 * The appended rules use no scale at all: the populated metrics paint
 * directly (the `/ 0.75` prescale fed the settled sheet's uniform scale;
 * times `0.75` lands on the same scored size), the line height is the
 * floated line's own, and only a translate moves the label — so no edge can
 * be wrong in any direction, and an empty focused or autofilled label gets
 * the same size. The baseline variant rides the same rules: its token block
 * sets the populated metrics to Body Large, and the same multiplication
 * paints its 12px. Inline mode only: link mode serves whole files. No rules
 * are appended when the rendered root has no label.
 */
export const firstPaintDirectionNeutralLabel = (): string => {
  const field = "mtrl-text-field";
  const label = `.${field}__label`;
  const populated = `${field}-populated-label`;
  const legacy = `var(--${field}-outlined-legacy, 0)`;
  const autofill = `:is(:not(:placeholder-shown), :autofill, :-webkit-autofill)`;
  const floatedFilled = `.${field}--filled:not(.${field}--empty) ${label}, .${field}--filled.${field}--focused ${label}, .${field}--filled:has(.${field}__input${autofill}) ${label}`;
  const floatedBaseline = `.${field}--baseline:not(.${field}--empty) ${label}, .${field}--baseline.${field}--focused ${label}, .${field}--baseline:has(.${field}__input${autofill}) ${label}`;
  const floatedOutlined = `.${field}--outlined:not(.${field}--empty) ${label}, .${field}--outlined.${field}--focused ${label}, .${field}--outlined:has(.${field}__input${autofill}) ${label}`;
  const populatedPainted = [
    `  font-size: calc(var(--${populated}-size, calc(11px / 0.75)) * 0.75);`,
    `  font-weight: var(--${populated}-weight, 500);`,
    `  letter-spacing: calc(var(--${populated}-tracking, calc(0.5px / 0.75)) * 0.75);`,
    `  line-height: 16px;`,
  ];
  return [
    `${floatedFilled}, ${floatedBaseline} {`,
    `  transform: translateY(calc(-12px - 16px / 2));`,
    ...populatedPainted,
    `}`,
    `${floatedOutlined} {`,
    `  transform: translateY(calc((1 - ${legacy}) * -20px - max(${legacy} * 20px, ${legacy} * (28px + var(--mtrl-density, 0) * 2px)) - ${legacy} * 37.5%));`,
    ...populatedPainted,
    `}`,
  ].join("\n");
};

/**
 * `present` is the class set of the rendered shadow root. Inline mode drops
 * every rule the root can never match; link mode serves whole files and takes
 * no set.
 */
export const renderStyles = (spec: ElementSpec<ElementComponent>, options: RenderOptions, present?: ReadonlySet<string>): string => {
  const names = styleNames([...SHADOW_BASE_STYLES, ...spec.styles]);
  const nonceAttr = options.nonce ? ` nonce="${escapeAttribute(options.nonce)}"` : "";
  if (options.styles === "link") {
    const base = options.cssBase.replace(/\/$/, "");
    // The opt-in segmented button has no separate host stylesheet.
    const sheets = spec.name === "segmented-button" ? names : [`hosts/${spec.name}`, ...names];
    return sheets.map(name => {
      const path = name === "compat-3.16" ? "../../compat/3.16.css" : `${name}.css`;
      return `<link rel="stylesheet"${nonceAttr} href="${escapeAttribute(`${base}/${path}`)}">`;
    }).join("");
  }
  const sources = [styleText(`host:${spec.name}`) ?? hostStyleText(spec), ...names.map(name => {
    const text = styleText(name);
    if (text === undefined) throw new TypeError(`Missing SSR CSS module: ${name}`);
    return text;
  })];
  const css = sources.join("\n");
  // The direction-neutral first-paint label rides along whenever the sheet
  // set includes the shared field styles (the text field and the select) AND
  // the rendered root carries a label — a field group or a no-label field
  // gets no label rules (#1066 P3). Rewritten under the same class prefix as
  // the sheets it follows — the tag prefix in RenderOptions names elements,
  // not classes. Appended after pruning: the pruner owns the sheet rules and
  // re-serializes them, so it must not rewrite the override, whose selectors
  // match by construction.
  const pruned = present === undefined ? css : pruneStyles(css, present);
  const withFirstPaint = spec.styles.includes("text-field") && (present === undefined || present.has(`${PREFIX}-text-field__label`))
    ? `${pruned}\n${rewriteStylePrefix(firstPaintDirectionNeutralLabel(), PREFIX)}`
    : pruned;
  return `<style${nonceAttr}>${rawText("style", withFirstPaint)}</style>`;
};
