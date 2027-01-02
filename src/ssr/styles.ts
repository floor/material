// src/ssr/styles.ts
import { hostStyleText, SHADOW_BASE_STYLES, type ElementSpec, type ElementComponent } from "../elements/define";
import { styleNames, styleText } from "../elements/styles";
import { escapeAttribute, rawText } from "./serialize";
import { pruneStyles } from "./prune-styles";
import type { RenderOptions } from "./render-element";

export interface ForeignStylesheet {
  readonly tag: string;
  readonly cssBase?: string;
}

/**
 * `present` is the class set of the rendered shadow root. Inline mode drops
 * every rule the root can never match; link mode serves whole files and takes
 * no set.
 */
export const renderStyles = (
  spec: ElementSpec<ElementComponent>,
  options: RenderOptions,
  present?: ReadonlySet<string>,
  foreign?: ForeignStylesheet,
): string => {
  const nonceAttr = options.nonce ? ` nonce="${escapeAttribute(options.nonce)}"` : "";
  if (foreign) {
    const file = `${spec.name}.css`;
    if (options.styles !== "link") {
      throw new TypeError(`${foreign.tag}: no inline stylesheet for ${file}`);
    }
    if (foreign.cssBase === undefined) {
      throw new TypeError(`${foreign.tag}: no address for ${file}`);
    }
    return `<link rel="stylesheet"${nonceAttr} href="${escapeAttribute(`${foreign.cssBase}/${file}`)}">`;
  }
  const names = styleNames([...SHADOW_BASE_STYLES, ...spec.styles]);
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
  return `<style${nonceAttr}>${rawText("style", present === undefined ? css : pruneStyles(css, present))}</style>`;
};
