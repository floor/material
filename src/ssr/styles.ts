// src/ssr/styles.ts
import { hostStyleText, SHADOW_BASE_STYLES, type ElementSpec, type ElementComponent } from "../elements/define";
import { styleNames, styleText } from "../elements/styles";
import { PREFIX } from "../core/config";
import { escapeAttribute, rawText } from "./serialize";
import { pruneStyles } from "./prune-styles";
import type { RenderOptions } from "./render-element";

/**
 * First paint of a label that is already raised. The component sheet keeps
 * `scale(0.75)` and a physical origin, and a stylesheet `direction` is
 * invisible to `:dir()` inside the shadow root, so that origin stays on the
 * left until upgrade. The box here is the full width minus the start inset,
 * divided by 0.75, with an equal negative margin on each side and origin
 * top centre. The box is border-box, and its end padding is a third of the
 * room, so the text measure is the room and the glyphs still start at the
 * box edge. The settled label has no end inset. Wrapping, clipping and
 * ellipsis stay the sheet's. The sheet also supplies the transform, line
 * height and font, so an empty focused label keeps the body size.
 * Appended only when the rendered root has a label. Link mode serves the
 * sheet files unchanged, so a page that links the stylesheets keeps the
 * old edge.
 */
export const raisedLabelPaint = (prefix: string): string => {
  const field = `${prefix}-text-field`;
  const label = `.${field}__label`;
  const populated = `.${field}__input:is(:not(:placeholder-shown), :autofill, :-webkit-autofill)`;
  const floated = (variant: string): string => [
    `.${field}--${variant}:not(.${field}--empty) ${label}`,
    `.${field}--${variant}.${field}--focused ${label}`,
    `.${field}--${variant}:has(${populated}) ${label}`,
  ].join(",\n");
  const room = (start: string): string => [
    // The custom property names lead with the configured prefix itself
    // (same string: field is `${prefix}-text-field`), as the source literal
    // check requires.
    `--${prefix}-text-field-label-room-start: ${start};`,
    `--${prefix}-text-field-label-room-end: 0px;`,
    "box-sizing: border-box;",
    `width: calc((100% - var(--${field}-label-room-start) - var(--${field}-label-room-end)) / 0.75);`,
    `padding-inline-end: calc((100% - var(--${field}-label-room-start) - var(--${field}-label-room-end)) / 3);`,
    `margin-inline: calc((100% - var(--${field}-label-room-start) - var(--${field}-label-room-end)) / 0.75 * -0.125);`,
    "transform-origin: top center;",
    "text-align: start;",
  ].map(line => `  ${line}`).join("\n");
  const filledStart = `var(--${field}-start, var(--${field}-padding-inline, 16px))`;
  const outlinedStart = `var(--${field}-outlined-floated-start, var(--${field}-start, 16px))`;
  return [
    `${floated("filled")},`,
    `${floated("baseline")} {`,
    room(filledStart),
    "}",
    `${floated("outlined")} {`,
    room(outlinedStart),
    "}",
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
  const pruned = present === undefined ? css : pruneStyles(css, present);
  const labelClass = `${PREFIX}-text-field__label`;
  const withRaised = spec.styles.includes("text-field") && present?.has(labelClass)
    ? `${pruned}\n${raisedLabelPaint(PREFIX)}`
    : pruned;
  return `<style${nonceAttr}>${rawText("style", withRaised)}</style>`;
};
