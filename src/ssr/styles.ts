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
 * The appended rules split the scale — `scale(1, 0.75)`, so the inline axis
 * has no pivot to get wrong — and paint the populated metrics directly (the
 * `/ 0.75` prescale fed the uniform scale; times `0.75` lands on the same
 * scored size). The box, the position and the vertical geometry are those of
 * the settled label, so the first paint equals the settled paint in both
 * directions and the upgrade does not move the label. The baseline variant
 * keeps its own Body Large rules; the appended rules name filled and
 * outlined only. Inline mode only: link mode serves whole files.
 */
export const firstPaintDirectionNeutralLabel = (): string => {
  const field = "mtrl-text-field";
  const label = `.${field}__label`;
  const populated = `${field}-populated-label`;
  const legacy = `var(--${field}-outlined-legacy, 0)`;
  const autofill = `:is(:not(:placeholder-shown), :autofill, :-webkit-autofill)`;
  const floatedFilled = `.${field}--filled:not(.${field}--empty) ${label}, .${field}--filled.${field}--focused ${label}, .${field}--filled:has(.${field}__input${autofill}) ${label}`;
  const floatedOutlined = `.${field}--outlined:not(.${field}--empty) ${label}, .${field}--outlined.${field}--focused ${label}, .${field}--outlined:has(.${field}__input${autofill}) ${label}`;
  return [
    `${label} { transform-origin: center top; }`,
    `${floatedFilled} {`,
    `  transform: translateY(calc(-12px - 16px / 2)) scale(1, 0.75);`,
    `  transform-origin: center top;`,
    `}`,
    `${floatedOutlined} {`,
    `  transform: translateY(calc((1 - ${legacy}) * -20px - max(${legacy} * 20px, ${legacy} * (28px + var(--mtrl-density, 0) * 2px)) - ${legacy} * 37.5%)) scale(1, 0.75);`,
    `  transform-origin: center top;`,
    `}`,
    `.${field}--filled:not(.${field}--empty) ${label}, .${field}--outlined:not(.${field}--empty) ${label} {`,
    `  font-size: calc(var(--${populated}-size, calc(11px / 0.75)) * 0.75);`,
    `  letter-spacing: calc(var(--${populated}-tracking, calc(0.5px / 0.75)) * 0.75);`,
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
  // set includes the shared field styles (the text field and the select),
  // rewritten under the same class prefix as the sheets it follows — the
  // tag prefix in RenderOptions names elements, not classes. Appended after
  // pruning: the pruner owns the sheet rules and re-serializes them, so it
  // must not rewrite the override, whose selectors match by construction.
  const pruned = present === undefined ? css : pruneStyles(css, present);
  const withFirstPaint = spec.styles.includes("text-field")
    ? `${pruned}\n${rewriteStylePrefix(firstPaintDirectionNeutralLabel(), PREFIX)}`
    : pruned;
  return `<style${nonceAttr}>${rawText("style", withFirstPaint)}</style>`;
};
